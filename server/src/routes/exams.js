const express = require('express');
const router = express.Router();
const { examCodeSchema } = require('../utils/inputValidation');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Exam = require('../models/Exam');
const Session = require('../models/Session');
const Submission = require('../models/Submission');
const { calculateRiskScore } = require('../scoring/severityEngine');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireOwnedExam, findExamByIdentifier } = require('../middleware/examAccess');
const { exactCaseInsensitiveRegex } = require('../utils/regex');
const storageService = require('../services/storage');
const { broadcastToExam } = require('../sockets/violationSocket');
const { autoExpireFinishedExams } = require('../utils/examLifecycle');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
    fileFilter: (req, file, cb) => {
        if (file.mimetype === 'application/pdf' || 
            file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
            file.mimetype === 'application/msword') {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only PDF and DOCX files are allowed.'));
        }
    }
});

function handleUpload(req, res, next) {
    upload.single('paper')(req, res, (err) => {
        if (err) {
            return res.status(400).json({ error: err.message });
        }
        next();
    });
}

function generateRandomExamCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `EXAM-${code}`;
}

// POST /exams — Create a new exam (Teacher-facing)
router.post('/', requireAuth, handleUpload, async (req, res) => {
    try {
        const { title, status, durationMinutes, rules, scheduledStartAt } = req.body;
        if (req.body.requireSecondaryCamera !== undefined && ![true, false, 'true', 'false'].includes(req.body.requireSecondaryCamera)) return res.status(400).json({ error: 'Invalid side-camera requirement' });
        if (req.body.examCode !== undefined && req.body.examCode !== null && req.body.examCode !== '') {
            if (typeof req.body.examCode !== 'string' || !/^[A-Za-z0-9-]{3,32}$/.test(req.body.examCode.trim())) {
                return res.status(400).json({ error: 'Invalid exam code' });
            }
        }
        let examCode = (typeof req.body.examCode === 'string' && req.body.examCode.trim())
            ? req.body.examCode.trim().toUpperCase()
            : null;

        if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) {
            return res.status(400).json({ error: 'Exam title is required (max 200 characters).' });
        }
        if (status && !['draft', 'scheduled', 'active', 'completed'].includes(status)) return res.status(400).json({ error: 'Invalid exam status' });
        let parsedScheduledStart = null;
        if (status === 'scheduled') {
            if (typeof scheduledStartAt !== 'string' || !scheduledStartAt.trim()) return res.status(400).json({ error: 'Scheduled start date and time is required.' });
            const dt = new Date(scheduledStartAt);
            if (Number.isNaN(dt.getTime())) return res.status(400).json({ error: 'Invalid scheduled start date/time.' });
            if (dt.getTime() <= Date.now() - 60_000) return res.status(400).json({ error: 'Scheduled start time must be in the future.' });
            parsedScheduledStart = dt;
        }
        if (durationMinutes !== undefined && (!Number.isInteger(Number(durationMinutes)) || Number(durationMinutes) < 1 || Number(durationMinutes) > 720)) return res.status(400).json({ error: 'Invalid exam duration' });

        if (!examCode) {
            examCode = generateRandomExamCode();
        }

        // Check if code already exists
        const existing = await Exam.findOne({ examCode });
        if (existing) {
            return res.status(400).json({ error: `Exam code "${examCode}" already exists. Please choose a different code.` });
        }

        let parsedRules = {};
        if (rules) {
            try {
                parsedRules = typeof rules === 'string' ? JSON.parse(rules) : rules;
            } catch (e) {
                return res.status(400).json({ error: 'Invalid rules JSON' });
            }
        }
        if (!parsedRules || typeof parsedRules !== 'object' || Array.isArray(parsedRules)) return res.status(400).json({ error: 'Invalid rules' });
        const permittedFiles = parsedRules.permittedFiles ?? [];
        if (!Array.isArray(permittedFiles) || permittedFiles.length > 50 || permittedFiles.some(file =>
            typeof file !== 'string' || file.length > 1024 || /[\x00*?]/.test(file) ||
            !/^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\)/.test(file.trim()))) {
            return res.status(400).json({ error: 'Permitted files must be at most 50 exact, absolute Windows file paths (no wildcards).' });
        }
        if (parsedRules.autoTerminateRiskScore !== undefined && (!Number.isFinite(Number(parsedRules.autoTerminateRiskScore)) || Number(parsedRules.autoTerminateRiskScore) < 0 || Number(parsedRules.autoTerminateRiskScore) > 100)) return res.status(400).json({ error: 'Invalid risk threshold' });

        let parsedAllowedApps = [];
        if (req.body.allowedApplications) {
            try {
                parsedAllowedApps = typeof req.body.allowedApplications === 'string' 
                    ? JSON.parse(req.body.allowedApplications) 
                    : req.body.allowedApplications;
            } catch (e) {
                return res.status(400).json({ error: 'Invalid allowedApplications JSON' });
            }
        }

        let parsedAllowedRolls = [];
        const restrictToAllowedStudents =
            req.body.restrictToAllowedStudents === true || req.body.restrictToAllowedStudents === 'true';
        if (req.body.allowedRollNumbers) {
            try {
                const rawList = typeof req.body.allowedRollNumbers === 'string'
                    ? JSON.parse(req.body.allowedRollNumbers)
                    : req.body.allowedRollNumbers;
                if (!Array.isArray(rawList)) {
                    return res.status(400).json({ error: 'allowedRollNumbers must be an array' });
                }
                parsedAllowedRolls = [...new Set(
                    rawList
                        .map(r => String(r || '').trim().toUpperCase())
                        .filter(r => r.length >= 2 && r.length <= 35)
                )].slice(0, 1000);
            } catch (e) {
                return res.status(400).json({ error: 'Invalid allowedRollNumbers JSON' });
            }
        }
        if (restrictToAllowedStudents && parsedAllowedRolls.length === 0) {
            return res.status(400).json({ error: 'Please add at least one allowed roll number, or switch access to Everyone.' });
        }

        let paperPath = null;
        let paperFilename = null;
        if (req.file) {
            const uniqueFilename = `${examCode.replace(/[^a-zA-Z0-9-]/g, '')}-${Date.now()}${path.extname(req.file.originalname)}`;
            const saved = await storageService.save(req.file.buffer, uniqueFilename, 'papers');
            paperPath = saved.path;
            paperFilename = req.file.originalname;
        }

        const teacherId = req.teacher?.teacherId || null;
        const teacherName = req.teacher?.name || req.teacher?.email || 'Examiner';

        const examData = {
            title: title.trim(),
            examCode,
            examId: examCode,
            createdBy: teacherId,
            createdByName: teacherName,
            status: status || 'draft',
            scheduledStartAt: parsedScheduledStart,
            examType: req.body.examType === 'physical_lab' ? 'physical_lab' : 'online',
            requireSecondaryCamera: req.body.examType === 'physical_lab'
                ? false
                : (req.body.requireSecondaryCamera === true || req.body.requireSecondaryCamera === 'true'),
            durationMinutes: durationMinutes ? Number(durationMinutes) : 60,
            rules: {
                detectCellPhone: parsedRules.detectCellPhone !== undefined ? Boolean(parsedRules.detectCellPhone) : true,
                detectMultiplePersons: parsedRules.detectMultiplePersons !== undefined ? Boolean(parsedRules.detectMultiplePersons) : true,
                enforceAppWhitelist: parsedRules.enforceAppWhitelist !== undefined ? Boolean(parsedRules.enforceAppWhitelist) : true,
                permittedFiles: [...new Set(permittedFiles.map(file => file.trim()))],
                detectLookingAway: parsedRules.detectLookingAway !== undefined ? Boolean(parsedRules.detectLookingAway) : true,
                autoTerminateRiskScore: parsedRules.autoTerminateRiskScore !== undefined ? Number(parsedRules.autoTerminateRiskScore) : 80
            },
            allowedApplications: Array.isArray(parsedAllowedApps) ? parsedAllowedApps : [],
            restrictToAllowedStudents,
            allowedRollNumbers: restrictToAllowedStudents ? parsedAllowedRolls : [],
            paperPath,
            paperFilename,
            createdAt: new Date(),
            extraMinutes: 0
        };

        if (examData.status === 'active') {
            if (!examData.paperPath) {
                // If no question paper is attached, start immediately
                examData.startedAt = new Date();
                examData.endTime = new Date(Date.now() + (examData.durationMinutes) * 60 * 1000);
                examData.paperReleased = true;
            } else {
                // Question paper attached: enter waiting lobby by default
                // Timer and startedAt will be established when examiner clicks 'Release Paper'
                examData.paperReleased = false;
                examData.startedAt = null;
                examData.endTime = null;
            }
        } else {
            examData.paperReleased = false;
            examData.startedAt = null;
            examData.endTime = null;
        }

        const newExam = new Exam(examData);
        const savedExam = await newExam.save();

        // Record Teacher Action in Audit Log
        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'EXAM_CREATED',
            targetType: 'exam',
            targetId: savedExam._id,
            targetSummary: `Created new Exam: "${savedExam.title}" (Code: ${savedExam.examCode})`,
            details: {
                examCode: savedExam.examCode,
                title: savedExam.title,
                durationMinutes: savedExam.durationMinutes,
                hasPaper: Boolean(savedExam.paperPath)
            }
        });

        res.status(201).json({
            message: 'Exam created successfully',
            exam: savedExam
        });
    } catch (err) {
        console.error('Error creating exam:', err);
        res.status(500).json({ error: 'Failed to create exam', details: err.message });
    }
});

// GET /exams — List exams sorted newest first (Teacher-facing)
router.get('/', requireAuth, async (req, res) => {
    try {
        const { autoExpireFinishedExams } = require('../utils/examLifecycle');
        await autoExpireFinishedExams(req.app.locals.io);

        const filter = {};
        if (req.query.status) {
            filter.status = req.query.status.toLowerCase();
        }

        const currentTeacherId = req.teacher?.teacherId ? String(req.teacher.teacherId) : null;
        const isAdmin = req.teacher?.role === 'admin' || req.teacher?.role === 'super_admin';

        // Regular examiners only see exams they created. Admins view all department exams.
        if (!isAdmin && currentTeacherId) {
            filter.createdBy = currentTeacherId;
        }

        const exams = await Exam.find(filter).sort({ createdAt: -1 });
        
        // Enrich exams with active and total student counts and fallback title/code
        const enrichedExams = await Promise.all(exams.map(async (exam) => {
            const code = exam.examCode || exam.examId || 'EXAM';
            const examRegex = exactCaseInsensitiveRegex(code);
            const [activeStudents, totalStudents] = await Promise.all([
                Session.countDocuments({ examId: examRegex, status: 'active' }),
                Session.countDocuments({ examId: examRegex })
            ]);
            const isMine = currentTeacherId && exam.createdBy ? String(exam.createdBy) === currentTeacherId : false;

            return {
                ...exam.toObject(),
                examCode: code,
                title: exam.title || `Exam Session (${code})`,
                status: exam.status || 'draft',
                activeStudents,
                totalStudents,
                isMine
            };
        }));

        res.json(enrichedExams);
    } catch (err) {
        console.error('Error fetching exams:', err);
        res.status(500).json({ error: 'Failed to fetch exams' });
    }
});

// GET /exams/code/:code — Get exam by code
router.get('/code/:code', async (req, res) => {
    if (!examCodeSchema.safeParse(req.params.code).success) {
        return res.status(400).json({ error: 'Exam code must contain 3-32 letters, numbers or hyphens, including a letter or number.' });
    }
    try {
        await autoExpireFinishedExams(req.app.locals.io);
        const examCode = req.params.code.trim().toUpperCase();
        let exam = await Exam.findOne({ examCode });
        if (!exam) {
            return res.status(404).json({ error: `Exam code "${examCode}" not found.` });
        }

        if (exam.status === 'scheduled' && exam.scheduledStartAt) {
            const startLabel = new Date(exam.scheduledStartAt).toLocaleString();
            return res.status(403).json({
                error: `Exam "${exam.title || examCode}" is scheduled to start at ${startLabel}. Please try again when it opens.`,
                scheduled: true,
                scheduledStartAt: exam.scheduledStartAt
            });
        }

        // If exam is active and question paper was already released, late joining is prohibited
        if (exam.status === 'active' && exam.paperPath && exam.paperReleased === true) {
            return res.status(403).json({
                error: `Lobby is closed for "${examCode}". The question paper has already been released by the examiner. Late entry is not permitted.`,
                lobbyClosed: true,
                paperReleased: true
            });
        }

        // If exam is active and has no paper attached (untimed/immediate mode), stamp startedAt if not set
        if (exam.status === 'active' && !exam.startedAt && (!exam.paperPath || exam.paperReleased !== false)) {
            exam.startedAt = new Date();
            exam.endTime = new Date(Date.now() + ((exam.durationMinutes || 60) + (exam.extraMinutes || 0)) * 60 * 1000);
            await exam.save();
        }

        res.json({
            title: exam.title,
            examCode: exam.examCode,
            examType: exam.examType,
            status: exam.status,
            allowedApplications: exam.allowedApplications,
            rules: exam.rules,
            requireSecondaryCamera: exam.requireSecondaryCamera === true,
            paperReleased: exam.paperReleased,
            serverTime: new Date()
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch exam details' });
    }
});

// GET /exams/:examId/summary — Aggregated analytics & session list for completed/any exam (Teacher-facing)
router.get('/:examId/summary', requireAuth, requireOwnedExam, async (req, res) => {
    try {
        const examIdentifier = req.params.examId;
        let exam = null;
        
        if (examIdentifier.match(/^[0-9a-fA-F]{24}$/)) {
            exam = await Exam.findById(examIdentifier);
        }
        if (!exam) {
            exam = await Exam.findOne({ 
                $or: [
                    { examCode: exactCaseInsensitiveRegex(examIdentifier) },
                    { examId: exactCaseInsensitiveRegex(examIdentifier) }
                ] 
            });
        }

        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }

        const code = exam.examCode || exam.examId;
        const sessions = await Session.find({
            $or: [
                { examId: exactCaseInsensitiveRegex(code) },
                { examId: exam._id.toString() }
            ]
        }).sort({ startTime: -1 });

        const sessionSummaries = await Promise.all(sessions.map(async (session) => {
            const scoreData = await calculateRiskScore(session._id);
            const submission = await Submission.findOne({ sessionId: session._id.toString() });

            return {
                sessionId: session._id,
                studentId: session.studentId,
                studentName: session.studentName || session.studentId,
                rollNumber: session.rollNumber || session.studentId,
                examId: session.examId,
                status: session.status,
                startTime: session.startTime,
                endTime: session.endTime,
                finalRiskScore: scoreData.riskScore,
                violationCount: scoreData.violationCount,
                submitted: !!submission,
                submissionStatus: submission ? 'Submitted' : 'Not Submitted',
                submissionType: submission ? submission.submissionType : null,
                submittedAt: submission ? submission.uploadedAt : null
            };
        }));

        const totalStudents = sessionSummaries.length;
        const totalViolations = sessionSummaries.reduce((sum, s) => sum + s.violationCount, 0);
        const avgRiskScore = totalStudents > 0 
            ? Math.round(sessionSummaries.reduce((sum, s) => sum + s.finalRiskScore, 0) / totalStudents) 
            : 0;

        // Calculate risk score distribution
        const riskDistribution = { high: 0, moderate: 0, low: 0 };
        sessionSummaries.forEach(s => {
            if (s.finalRiskScore >= 60) riskDistribution.high++;
            else if (s.finalRiskScore >= 30) riskDistribution.moderate++;
            else riskDistribution.low++;
        });

        // Calculate violation type breakdown
        const sessionIds = sessions.map(s => s._id.toString());
        const Violation = require('../models/Violation');
        const violations = await Violation.find({ sessionId: { $in: sessionIds } });

        const violationBreakdown = {};
        const pendingLateBySession = new Map();
        violations.forEach(v => {
            const key = v.type || 'other';
            violationBreakdown[key] = (violationBreakdown[key] || 0) + 1;
            if (v.receivedLate && v.decision !== 'confirmed' && v.decision !== 'dismissed') {
                const id = String(v.sessionId);
                pendingLateBySession.set(id, (pendingLateBySession.get(id) || 0) + 1);
            }
        });
        sessionSummaries.forEach(s => { s.pendingLateEvidenceCount = pendingLateBySession.get(String(s.sessionId)) || 0; });

        res.json({
            exam,
            totalStudents,
            totalViolations,
            avgRiskScore,
            riskDistribution,
            violationBreakdown,
            pendingLateEvidenceCount: [...pendingLateBySession.values()].reduce((sum, count) => sum + count, 0),
            sessions: sessionSummaries
        });
    } catch (err) {
        console.error('Error fetching exam summary:', err);
        res.status(500).json({ error: 'Failed to fetch exam summary', details: err.message });
    }
});

// GET /exams/:examId — Get single exam details (Teacher-facing)
router.get('/:examId', requireAuth, requireOwnedExam, async (req, res) => {
    try {
        const exam = await findExamByIdentifier(req.params.examId);
        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }
        res.json(exam);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch exam details' });
    }
});

// PATCH /exams/:examId/status — Update status (Teacher-facing)
router.patch('/:examId/status', requireAuth, requireOwnedExam, async (req, res) => {
    try {
        const { status } = req.body;
        if (!['draft', 'active', 'completed'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status value. Must be draft, active, or completed.' });
        }

        const exam = await findExamByIdentifier(req.params.examId);
        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }

        exam.status = status;

        if (status === 'active' && !exam.startedAt) {
            exam.startedAt = new Date();
            exam.endTime = new Date(Date.now() + ((exam.durationMinutes || 60) + (exam.extraMinutes || 0)) * 60 * 1000);
        }

        await exam.save();

        // If exam is completed, close out any remaining active student sessions for this exam
        if (status === 'completed') {
            const code = exam.examCode || exam.examId;
            await Session.updateMany(
                { 
                    examId: exactCaseInsensitiveRegex(code), 
                    status: 'active' 
                },
                { 
                    status: 'completed', 
                    endTime: new Date() 
                }
            );
        }

        res.json({ message: 'Exam status updated', exam });
    } catch (err) {
        console.error('Error updating exam status:', err);
        res.status(500).json({ error: 'Failed to update status' });
    }
});

// POST /exams/:examId/extend-time — Extend global duration for all students in exam (Teacher-facing)
router.post('/:examId/extend-time', requireAuth, requireOwnedExam, async (req, res) => {
    try {
        const { addMinutes } = req.body;
        const minutes = Number(addMinutes);
        if (!minutes || isNaN(minutes) || minutes <= 0) {
            return res.status(400).json({ error: 'addMinutes must be a positive number.' });
        }

        let exam = null;
        if (req.params.examId.match(/^[0-9a-fA-F]{24}$/)) {
            exam = await Exam.findById(req.params.examId);
        }
        if (!exam) {
            exam = await Exam.findOne({
                $or: [
                    { examCode: exactCaseInsensitiveRegex(req.params.examId) },
                    { examId: exactCaseInsensitiveRegex(req.params.examId) }
                ]
            });
        }

        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }

        exam.extraMinutes = (exam.extraMinutes || 0) + minutes;
        
        // If already started, extend endTime based on startedAt
        if (exam.startedAt) {
            exam.endTime = new Date(exam.startedAt.getTime() + ((exam.durationMinutes || 60) + exam.extraMinutes) * 60 * 1000);
        } else {
            exam.startedAt = new Date();
            exam.endTime = new Date(Date.now() + ((exam.durationMinutes || 60) + exam.extraMinutes) * 60 * 1000);
        }

        await exam.save();

        // Update all active sessions for this exam
        const code = exam.examCode || exam.examId;
        await Session.updateMany(
            {
                $or: [
                    { examId: exactCaseInsensitiveRegex(code) },
                    { examId: exam._id.toString() }
                ],
                status: 'active'
            },
            {
                $set: {
                    endTime: exam.endTime,
                    extraMinutes: exam.extraMinutes
                }
            }
        );

        // Broadcast to all dashboard clients and candidate apps
        const io = req.app.locals.io;
        if (io) {
            await broadcastToExam(io, code, 'timeExtended', {
                examId: code,
                addMinutes: minutes,
                extraMinutes: exam.extraMinutes,
                newEndTime: exam.endTime,
                totalDurationMinutes: (exam.durationMinutes || 60) + exam.extraMinutes
            });
        }

        // Record Audit Log
        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'EXAM_TIME_EXTENDED',
            targetType: 'exam',
            targetId: exam._id,
            targetSummary: `Extended time by +${minutes} mins for Exam: "${exam.title}" (${code}). New total: ${(exam.durationMinutes || 60) + exam.extraMinutes} mins.`,
            details: {
                examCode: code,
                addMinutes: minutes,
                totalExtraMinutes: exam.extraMinutes,
                newEndTime: exam.endTime
            }
        });

        res.json({
            message: `Exam time extended by +${minutes} minutes`,
            exam: {
                ...exam.toObject(),
                totalDurationMinutes: (exam.durationMinutes || 60) + exam.extraMinutes,
                serverTime: new Date()
            }
        });
    } catch (err) {
        console.error('Error extending exam time:', err);
        res.status(500).json({ error: 'Failed to extend exam time', details: err.message });
    }
});

// POST /exams/:examId/release-paper — Release question paper to all candidates simultaneously (Teacher-facing)
router.post('/:examId/release-paper', requireAuth, requireOwnedExam, async (req, res) => {
    try {
        let exam = null;
        if (req.params.examId.match(/^[0-9a-fA-F]{24}$/)) {
            exam = await Exam.findById(req.params.examId);
        }
        if (!exam) {
            exam = await Exam.findOne({
                $or: [
                    { examCode: exactCaseInsensitiveRegex(req.params.examId) },
                    { examId: exactCaseInsensitiveRegex(req.params.examId) }
                ]
            });
        }

        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }

        if (!exam.paperPath) {
            return res.status(400).json({ error: 'Cannot release paper: No question paper has been uploaded for this exam.' });
        }

        const now = new Date();
        exam.paperReleased = true;
        exam.paperReleasedAt = now;

        // When paper is released, establish the official exam start and end times NOW
        exam.startedAt = now;
        exam.endTime = new Date(now.getTime() + ((exam.durationMinutes || 60) + (exam.extraMinutes || 0)) * 60 * 1000);

        await exam.save();

        // Update all active sessions
        const code = exam.examCode || exam.examId;
        await Session.updateMany(
            {
                $or: [
                    { examId: exactCaseInsensitiveRegex(code) },
                    { examId: exam._id.toString() }
                ],
                status: 'active'
            },
            {
                $set: {
                    endTime: exam.endTime
                }
            }
        );

        // Broadcast to all connected candidate apps and dashboard clients
        const io = req.app.locals.io;
        if (io) {
            await broadcastToExam(io, code, 'paperReleased', {
                examId: code,
                startedAt: exam.startedAt,
                endTime: exam.endTime,
                paperReleasedAt: exam.paperReleasedAt,
                totalDurationMinutes: (exam.durationMinutes || 60) + (exam.extraMinutes || 0)
            });
        }

        // Record in Teacher Audit Log
        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'PAPER_RELEASED',
            targetType: 'exam',
            targetId: exam._id,
            targetSummary: `Released question paper for Exam: "${exam.title}" (${code}) to all candidates simultaneously.`,
            details: {
                examCode: code,
                startedAt: exam.startedAt,
                endTime: exam.endTime,
                filename: exam.paperFilename
            }
        });

        res.json({
            message: 'Question paper released to all students successfully!',
            exam: {
                ...exam.toObject(),
                totalDurationMinutes: (exam.durationMinutes || 60) + (exam.extraMinutes || 0),
                serverTime: new Date()
            }
        });
    } catch (err) {
        console.error('Error releasing question paper:', err);
        res.status(500).json({ error: 'Failed to release question paper', details: err.message });
    }
});

// POST /exams/:examId/paper — Attach / update question paper (Teacher-facing)
router.post('/:examId/paper', requireAuth, requireOwnedExam, handleUpload, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No paper file uploaded.' });
        }

        const exam = await findExamByIdentifier(req.params.examId);
        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }

        const previousPaper = exam.paperPath;

        const uniqueFilename = `${(exam.examCode || req.params.examId).replace(/[^a-zA-Z0-9-]/g, '')}-${Date.now()}${path.extname(req.file.originalname)}`;
        const saved = await storageService.save(req.file.buffer, uniqueFilename, 'papers');

        exam.paperPath = saved.path;
        exam.paperFilename = req.file.originalname;
        await exam.save();
        if (previousPaper) await storageService.delete(previousPaper);

        // Record Teacher Action in Audit Log
        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'PAPER_UPDATED',
            targetType: 'exam',
            targetId: exam._id,
            targetSummary: `Updated Question Paper for Exam: "${exam.title}" (${exam.paperFilename})`,
            details: { examId: exam.examCode || exam._id, filename: exam.paperFilename, path: exam.paperPath }
        });

        res.json({ message: 'Question paper updated successfully', exam });
    } catch (err) {
        res.status(500).json({ error: 'Failed to update exam paper' });
    }
});

// DELETE /exams/:examId — Delete an exam (Teacher-facing)
router.delete('/:examId', requireAuth, requireOwnedExam, async (req, res) => {
    try {
        const existingExam = await findExamByIdentifier(req.params.examId);
        if (!existingExam) {
            return res.status(404).json({ error: 'Exam not found' });
        }
        const exam = await Exam.findByIdAndDelete(existingExam._id);
        if (!exam) {
            return res.status(404).json({ error: 'Exam not found' });
        }

        // Delete paper file from storage if exists
        if (exam.paperPath) {
            await storageService.delete(exam.paperPath);
        }

        // Record Teacher Action in Audit Log
        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'EXAM_DELETED',
            targetType: 'exam',
            targetId: req.params.examId,
            targetSummary: `Deleted Exam: "${exam.title}" (Code: ${exam.examCode})`,
            details: { examCode: exam.examCode, title: exam.title }
        });

        res.json({ message: 'Exam deleted successfully', examId: req.params.examId });
    } catch (err) {
        console.error('Error deleting exam:', err);
        res.status(500).json({ error: 'Failed to delete exam', details: err.message });
    }
});

module.exports = router;
