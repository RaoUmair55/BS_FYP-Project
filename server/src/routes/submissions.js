const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const mongoose = require('mongoose');
const Submission = require('../models/Submission');
const Session = require('../models/Session');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireOwnedSession } = require('../middleware/examAccess');
const { requireSessionAuthAllowEnded } = require('../middleware/sessionAuth');
const storageService = require('../services/storage');

const ALLOWED_SUBMISSION_EXTENSIONS = new Set([
    '.pdf', '.doc', '.docx', '.txt', '.md', '.csv', '.rtf', '.odt',
    '.ppt', '.pptx', '.xls', '.xlsx', '.zip',
    '.png', '.jpg', '.jpeg', '.webp',
    '.py', '.c', '.cpp', '.h', '.java', '.cs', '.sql', '.json', '.ipynb'
]);

const BLOCKED_SUBMISSION_MIME_TYPES = new Set([
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
    'text/javascript',
    'application/javascript',
    'application/x-javascript',
    'text/xml',
    'application/xml',
    'application/x-msdownload',
    'application/x-sh',
    'application/x-httpd-php'
]);

function sanitizeDownloadFilename(name, fallback = 'submission') {
    const base = path.basename(String(name || fallback))
        .replace(/[\r\n"\\/:*?<>|]/g, '_')
        .trim();
    return base || fallback;
}

// Use memory storage so file is passed to storageService
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(String(file.originalname || '')).toLowerCase();
        const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
        if (!ALLOWED_SUBMISSION_EXTENSIONS.has(ext) || BLOCKED_SUBMISSION_MIME_TYPES.has(mime)) {
            return cb(new Error('Unsupported or unsafe file type. Allowed formats include PDF, Office documents, images, plain text, source code, and ZIP archives.'));
        }
        cb(null, true);
    }
});

// Wrapper middleware to support both JSON body and multipart form data (answer file + optional whiteboard diagram PNG)
function handleUpload(req, res, next) {
    if (req.is('multipart/form-data')) {
        upload.fields([
            { name: 'file', maxCount: 1 },
            { name: 'diagram', maxCount: 1 }
        ])(req, res, (err) => {
            if (err) {
                return res.status(400).json({ error: err.message || 'Invalid submission file upload' });
            }
            next();
        });
    } else {
        next();
    }
}

// POST /submissions (Candidate-facing, session JWT required before multipart parsing)
router.post('/', requireSessionAuthAllowEnded, handleUpload, async (req, res) => {
    try {
        const bodySessionId = req.body ? req.body.sessionId : null;
        if (bodySessionId != null && String(bodySessionId) !== req.sessionClaims.sessionId) {
            return res.status(401).json({ error: 'Session credential does not match sessionId' });
        }
        const sessionId = req.sessionClaims.sessionId;
        const answerText = req.body?.answerText ?? '';

        if (!mongoose.Types.ObjectId.isValid(sessionId)) {
            return res.status(400).json({ error: 'Valid sessionId is required' });
        }
        if (typeof answerText !== 'string' || answerText.length > 100000) return res.status(400).json({ error: 'Invalid answerText' });

        const uploadedFile = (req.files && req.files.file && req.files.file[0]) || req.file || null;
        const uploadedDiagram = (req.files && req.files.diagram && req.files.diagram[0]) || null;

        const hasFile = !!uploadedFile;
        const hasDiagram = !!uploadedDiagram;
        const hasText = !!(answerText && answerText.trim().length > 0);

        const autoSubmitted = req.body && (req.body.autoSubmitted === 'true' || req.body.autoSubmitted === true);

        if (!hasFile && !hasDiagram && !hasText && !autoSubmitted) {
            return res.status(400).json({ error: 'Please provide typed text, a diagram, or attach an answer file.' });
        }

        let submissionType = 'text';
        if ((hasFile || hasDiagram) && hasText) submissionType = 'both';
        else if (hasFile || hasDiagram) submissionType = 'file';
        else if (hasText) submissionType = 'text';

        const session = await Session.findById(sessionId);
        if (!session) return res.status(404).json({ error: 'Active session not found' });
        if (session.status === 'terminated') {
            return res.status(403).json({ error: 'Session was terminated by examiner' });
        }
        const inAutoExpireGrace = session.status === 'completed'
            && session.autoSubmitted === true
            && autoSubmitted
            && (!session.endTime || Date.now() <= new Date(session.endTime).getTime() + 120_000);
        if (session.status !== 'active' && !inAutoExpireGrace) {
            return res.status(404).json({ error: 'Active session not found' });
        }
        if (session.endTime && Date.now() > new Date(session.endTime).getTime() + 60_000 && !autoSubmitted) {
            return res.status(403).json({ error: 'Submission window closed' });
        }
        if (await Submission.exists({ sessionId })) return res.status(409).json({ error: 'Exam already submitted' });

        let savedFile = null;
        if (uploadedFile) {
            const ext = path.extname(uploadedFile.originalname);
            const filename = `${sessionId}_${Date.now()}${ext}`;
            savedFile = await storageService.save(uploadedFile.buffer, filename, 'submissions');
        }

        let savedDiagram = null;
        if (uploadedDiagram) {
            const diagFilename = `${sessionId}_diagram_${Date.now()}.png`;
            savedDiagram = await storageService.save(uploadedDiagram.buffer, diagFilename, 'submissions');
        }

        const submission = new Submission({
            sessionId,
            submissionType,
            answerText: answerText || (autoSubmitted ? '[Auto-Submitted on Time Expiry - No text entered]' : ''),
            filename: uploadedFile ? uploadedFile.originalname : null,
            filePath: savedFile ? savedFile.url : null,
            fileSize: uploadedFile ? uploadedFile.size : 0,
            diagramPath: savedDiagram ? savedDiagram.url : null,
            uploadedAt: new Date()
        });

        await submission.save();

        try {
            await Session.findByIdAndUpdate(sessionId, {
                status: 'completed',
                endTime: new Date(),
                autoSubmitted: autoSubmitted
            });
        } catch (e) {
            // Ignore format mismatch if session ID is custom string
        }

        res.status(201).json({
            message: autoSubmitted ? 'Exam auto-submitted on time expiry' : 'Exam submitted successfully',
            submissionId: submission._id,
            submissionType: submission.submissionType,
            autoSubmitted
        });
    } catch (err) {
        console.error('Error processing submission:', err);
        res.status(500).json({ error: 'Failed to process submission', details: err.message });
    }
});

// GET /submissions — List all submissions scoped to exams owned by this teacher (or all exams for admin)
router.get('/', requireAuth, async (req, res) => {
    try {
        const Exam = require('../models/Exam');
        const currentTeacherId = req.teacher?.teacherId ? String(req.teacher.teacherId) : null;
        const isAdmin = req.teacher?.role === 'admin' || req.teacher?.role === 'super_admin';

        const examFilter = isAdmin ? {} : { createdBy: currentTeacherId };
        if (!isAdmin && !currentTeacherId) {
            return res.json({ exams: [], submissions: [] });
        }

        const ownedExams = await Exam.find(examFilter)
            .select('_id examCode examId title status examType durationMinutes createdAt')
            .sort({ createdAt: -1 })
            .lean();

        const examByCode = new Map();
        const allowedCodes = new Set();
        for (const ex of ownedExams) {
            const code = String(ex.examCode || ex.examId || '').toUpperCase();
            if (!code) continue;
            allowedCodes.add(code);
            examByCode.set(code, ex);
            if (ex.examId) examByCode.set(String(ex.examId).toUpperCase(), ex);
        }

        if (allowedCodes.size === 0) {
            return res.json({ exams: [], submissions: [] });
        }

        const allSubmissions = await Submission.find({})
            .sort({ uploadedAt: -1 })
            .limit(1000)
            .lean();

        const sessionIds = [...new Set(allSubmissions.map(s => s.sessionId).filter(id => mongoose.Types.ObjectId.isValid(id)))];
        const sessions = await Session.find({ _id: { $in: sessionIds } })
            .select('_id studentName rollNumber studentId examId status startTime endTime autoSubmitted')
            .lean();
        const sessionMap = new Map(sessions.map(s => [String(s._id), s]));

        const requestedExam = req.query.examId ? String(req.query.examId).trim().toUpperCase() : null;
        const enriched = [];

        for (const sub of allSubmissions) {
            const sess = sessionMap.get(String(sub.sessionId));
            if (!sess) continue;
            const examCode = String(sess.examId || '').toUpperCase();
            if (!allowedCodes.has(examCode)) continue;
            if (requestedExam && examCode !== requestedExam) continue;

            const exam = examByCode.get(examCode);
            enriched.push({
                ...sub,
                examCode,
                examTitle: exam?.title || examCode,
                examStatus: exam?.status || 'active',
                examType: exam?.examType || 'online',
                studentName: sess.studentName || sess.studentId || 'Candidate',
                rollNumber: sess.rollNumber || sess.studentId || 'N/A',
                sessionStatus: sess.status,
                autoSubmitted: Boolean(sess.autoSubmitted || (sub.answerText && sub.answerText.includes('[Auto-Submitted')))
            });
        }

        const examSummaries = ownedExams.map(ex => {
            const code = String(ex.examCode || ex.examId || '').toUpperCase();
            const count = enriched.filter(s => s.examCode === code).length;
            return {
                examCode: code,
                title: ex.title || code,
                status: ex.status || 'active',
                examType: ex.examType || 'online',
                submissionCount: count
            };
        });

        res.json({ exams: examSummaries, submissions: enriched });
    } catch (err) {
        console.error('Error listing teacher submissions:', err);
        res.status(500).json({ error: 'Failed to load submissions' });
    }
});

// PATCH /submissions/:id/review — Assign marks, review status, and teacher notes to a submission
router.patch('/:id/review', requireAuth, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ error: 'Invalid submission ID' });
        }

        const submission = await Submission.findById(req.params.id);
        if (!submission) return res.status(404).json({ error: 'Submission not found' });

        const session = await Session.findById(submission.sessionId);
        if (!session) return res.status(404).json({ error: 'Session not found' });

        const { ownsExam } = require('../middleware/examAccess');
        if (!await ownsExam(req, session.examId)) {
            return res.status(403).json({ error: 'Unauthorized access to submission' });
        }

        const allowedStatuses = ['ungraded', 'graded', 'incomplete', 'flagged'];
        const reviewStatus = req.body?.reviewStatus;
        if (reviewStatus !== undefined && !allowedStatuses.includes(reviewStatus)) {
            return res.status(400).json({ error: 'Invalid review status' });
        }

        const marks = req.body?.marks !== undefined ? String(req.body.marks).trim().slice(0, 40) : submission.marks;
        const teacherNote = req.body?.teacherNote !== undefined ? String(req.body.teacherNote).trim().slice(0, 1000) : submission.teacherNote;

        if (reviewStatus !== undefined) submission.reviewStatus = reviewStatus;
        submission.marks = marks;
        submission.teacherNote = teacherNote;
        submission.reviewedBy = req.teacher?.name || req.teacher?.email || 'Examiner';
        submission.reviewedAt = new Date();
        await submission.save();

        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'SUBMISSION_REVIEWED',
            targetType: 'submission',
            targetId: submission._id.toString(),
            targetSummary: `Evaluated submission for ${session.studentName || session.rollNumber} (${session.examId}): ${submission.reviewStatus}${marks ? ` (${marks})` : ''}`,
            details: { examId: session.examId, rollNumber: session.rollNumber, reviewStatus: submission.reviewStatus, marks }
        });

        res.json({ message: 'Evaluation saved', submission });
    } catch (err) {
        console.error('Error saving submission evaluation:', err);
        res.status(500).json({ error: 'Failed to save evaluation' });
    }
});

// GET /submissions/:sessionId
router.get('/:sessionId', requireAuth, requireOwnedSession, async (req, res) => {
    try {
        const submissions = await Submission.find({ sessionId: req.params.sessionId });
        res.json(submissions);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch submissions' });
    }
});

// GET /submissions/:id/file - Stream or download file preserving original student filename
router.get('/:id/file', requireAuth, async (req, res) => {
    try {
        const submission = await Submission.findById(req.params.id);
        if (!submission || !submission.filePath) {
            return res.status(404).json({ error: 'Submission file not found' });
        }

        const session = await Session.findById(submission.sessionId);
        if (!session) return res.status(404).json({ error: 'Session not found' });

        const { ownsExam } = require('../middleware/examAccess');
        if (!await ownsExam(req, session.examId)) {
            return res.status(403).json({ error: 'Unauthorized access to submission' });
        }

        const originalFilename = sanitizeDownloadFilename(submission.filename || path.basename(submission.filePath));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

        if (submission.filePath.startsWith('/uploads/') || !submission.filePath.startsWith('http')) {
            const relPath = submission.filePath.startsWith('/uploads/')
                ? submission.filePath.replace('/uploads/', '')
                : submission.filePath;
            const uploadsRoot = path.resolve(__dirname, '../../uploads');
            const absolutePath = path.resolve(uploadsRoot, relPath);
            if (!absolutePath.startsWith(uploadsRoot + path.sep)) {
                return res.status(400).json({ error: 'Invalid submission path' });
            }
            const fs = require('fs');
            if (!fs.existsSync(absolutePath)) {
                return res.status(404).json({ error: 'File not found on disk' });
            }

            // Always serve candidate submissions as attachment to prevent active content / stored XSS execution
            res.setHeader('Content-Disposition', `attachment; filename="${originalFilename}"; filename*=UTF-8''${encodeURIComponent(originalFilename)}`);
            return res.sendFile(absolutePath);
        } else {
            return res.redirect(submission.filePath);
        }
    } catch (err) {
        console.error('Error serving submission file:', err);
        res.status(500).json({ error: 'Failed to retrieve submission file' });
    }
});

module.exports = router;
