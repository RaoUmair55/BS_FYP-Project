const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const { createHash, randomUUID } = require('node:crypto');
const Violation = require('../models/Violation');
const Session = require('../models/Session');
const Exam = require('../models/Exam');
const { broadcastViolation, broadcastRiskScoreUpdate, broadcastViolationReview } = require('../sockets/violationSocket');
const { calculateRiskScore } = require('../scoring/severityEngine');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireOwnedSession, requireOwnedViolation } = require('../middleware/examAccess');
const { requireViolationAuth } = require('../middleware/sessionAuth');
const { exactCaseInsensitiveRegex } = require('../utils/regex');
const storageService = require('../services/storage');
const { broadcastToExam } = require('../sockets/violationSocket');
const multer = require('multer');

// Configure multer for screenshot and audio evidence uploads using memory storage
const upload = multer({ 
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 }
});

const uploadFields = upload.fields([
    { name: 'screenshot', maxCount: 1 },
    { name: 'audio', maxCount: 1 }
]);
const sideUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024, files: 1, fields: 8 } })
    .fields([{ name: 'screenshot', maxCount: 1 }]);
const sideRateLimit = require('express-rate-limit')({ windowMs: 60000, max: 20,
    keyGenerator: req => req.sessionClaims.sessionId, standardHeaders: true, legacyHeaders: false });

const router = express.Router();

function eventWindowError(session, timestamp) {
    const start = new Date(session.startTime).getTime();
    const end = session.endTime ? new Date(session.endTime).getTime() : null;
    if (!Number.isFinite(start) || (end !== null && !Number.isFinite(end)) || (session.status !== 'active' && end === null)) {
        return { status: 503, error: 'Session evidence window unavailable; retry later' };
    }
    if (timestamp < start || (end !== null && timestamp > end)) {
        return { status: 400, error: 'Event timestamp is outside the session exam window' };
    }
    return null;
}

function stableJson(value) {
    if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
    if (value && typeof value === 'object') {
        return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
    }
    return JSON.stringify(value);
}

// POST /violation — Authenticated candidate (front_camera) or paired phone (side_camera) ingestion
router.post('/violation', requireViolationAuth, (req, res, next) => (
    req.sessionClaims.scope === 'secondary_camera' ? sideRateLimit(req, res, next) : next()
), (req, res, next) => {
    (req.sessionClaims.scope === 'secondary_camera' ? sideUpload : uploadFields)(req, res, err => {
        if (err) return res.status(400).json({ error: 'Invalid or oversized evidence upload' });
        next();
    });
}, async (req, res) => {
    const uploadedAssets = [];
    let committed = false;
    try {
        // A failed database write must stay in the candidate's durable retry queue.
        if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'Database unavailable; retry later' });
        if (!mongoose.Types.ObjectId.isValid(req.body.sessionId)) return res.status(400).json({ error: 'Invalid sessionId' });
        if (String(req.body.sessionId) !== req.sessionClaims.sessionId) {
            return res.status(401).json({ error: 'Session credential does not match sessionId' });
        }
        let session = await Session.findById(req.body.sessionId);
        if (!session) return res.status(404).json({ error: 'Exam session not found' });
        const source = req.body.source || 'front_camera';
        const { SIDE_TYPES: sideTypes, SIDE_UPLOAD_SEVERITY: sideUploadSeverity } = require('../services/secondaryCamera');
        if (!['front_camera', 'side_camera'].includes(source)) return res.status(400).json({ error: 'Invalid source' });
        if (source === 'side_camera' || sideTypes.includes(req.body.type) || req.sessionClaims.scope === 'secondary_camera') {
            if (req.sessionClaims?.scope !== 'secondary_camera' || req.sessionClaims.sessionId !== String(session._id) ||
                source !== 'side_camera' || !Object.prototype.hasOwnProperty.call(sideUploadSeverity, req.body.type)) {
                return res.status(401).json({ error: 'Side-camera credential and matching session required' });
            }
            const exam = await Exam.findOne({ $or: [{ examCode: session.examId }, { examId: session.examId }] });
            if (!exam?.requireSecondaryCamera || exam.status !== 'active' || !session.candidateMonitoringStartedAt ||
                (exam.endTime && new Date(exam.endTime) <= new Date()) ||
                !session.secondaryCamera?.placementVerified || session.status !== 'active') {
                console.warn('[SideCamera Violation Rejected 409]', {
                    sessionId: String(session._id), type: req.body.type,
                    examStatus: exam?.status, monitoringStarted: Boolean(session.candidateMonitoringStartedAt),
                    placementVerified: Boolean(session.secondaryCamera?.placementVerified), sessionStatus: session.status
                });
                return res.status(409).json({ error: 'Side-camera violations are only accepted during a started exam' });
            }
            const image = req.files?.screenshot?.[0];
            if (!image || image.mimetype !== 'image/jpeg' || image.buffer.length > 512 * 1024 ||
                image.buffer[0] !== 0xff || image.buffer[1] !== 0xd8 || req.files?.audio) return res.status(400).json({ error: 'One JPEG snapshot under 512 KB is required' });
            req.body.severity = sideUploadSeverity[req.body.type];
        }
        const receivedAt = new Date();
        const rawTimestamp = req.body.timestamp ?? (session.status === 'active' ? receivedAt.toISOString() : null);
        if (typeof rawTimestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(rawTimestamp)) {
            return res.status(400).json({ error: 'A valid event timestamp with timezone is required' });
        }
        let timestamp = new Date(rawTimestamp);
        const [year, month, day] = rawTimestamp.slice(0, 10).split('-').map(Number);
        const invalidDate = !Number.isFinite(timestamp.getTime()) || month < 1 || month > 12 || day < 1 ||
            day > new Date(Date.UTC(year, month, 0)).getUTCDate();
        if (invalidDate) {
            return res.status(400).json({ error: 'Invalid or future event timestamp' });
        }
        // Real phones can have clock drift relative to the server; clamp live side-camera timestamps to server time.
        if (source === 'side_camera' && session.status === 'active') {
            const sessionStartMs = new Date(session.startTime).getTime();
            if (timestamp.getTime() > receivedAt.getTime() + 5000 || (Number.isFinite(sessionStartMs) && timestamp.getTime() < sessionStartMs)) {
                timestamp = receivedAt;
            }
        } else if (timestamp.getTime() > receivedAt.getTime() + 5000) {
            return res.status(400).json({ error: 'Invalid or future event timestamp' });
        }
        const numericSeverity = Number(req.body.severity);
        if (!Number.isInteger(numericSeverity) || numericSeverity < 1 || numericSeverity > 5) return res.status(400).json({ error: 'Invalid severity' });
        if (typeof req.body.type !== 'string' || !Violation.schema.path('type').enumValues.includes(req.body.type)) return res.status(400).json({ error: 'Invalid violation type' });
        let details = req.body.details;
        if (typeof details === 'string') {
            try {
                details = JSON.parse(details);
            } catch (e) { return res.status(400).json({ error: 'Invalid details JSON' }); }
        }
        if (details != null && (typeof details !== 'object' || Array.isArray(details))) return res.status(400).json({ error: 'Details must be an object' });
        if (req.body.eventId !== undefined && (typeof req.body.eventId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(req.body.eventId))) {
            return res.status(400).json({ error: 'Invalid eventId' });
        }
        const sessionId = String(session._id);
        const deliveryFingerprint = createHash('sha256').update(stableJson({ sessionId, type: req.body.type,
            severity: numericSeverity, timestamp: timestamp.toISOString(), details: details || {}, ...(source === 'side_camera' ? { source } : {}) })).digest('hex');
        const eventId = req.body.eventId || deliveryFingerprint;
        // Reuse MongoDB's existing unique _id index: no new index/migration is needed for retry safety.
        const id = new mongoose.Types.ObjectId(createHash('sha256').update(sessionId + ':' + eventId).digest('hex').slice(0, 24));
        const sameEvent = violation => violation.type === req.body.type && violation.severity === numericSeverity &&
            new Date(violation.timestamp).getTime() === timestamp.getTime() &&
            (!violation.deliveryFingerprint || violation.deliveryFingerprint === deliveryFingerprint);
        const existing = await Violation.findById(id);
        if (existing) {
            if (!sameEvent(existing)) {
                return res.status(400).json({ error: 'eventId was already used for a different event' });
            }
            return res.status(200).json({ ...existing.toObject(), duplicate: true });
        }
        let windowError = eventWindowError(session, timestamp.getTime());
        if (windowError) return res.status(windowError.status).json({ error: windowError.error });

        // Deduplicate rapid double-triggers for the same blocked pre-existing file upload within 15 seconds
        const isFileUploadPreExistingBlock =
            req.body.type === 'unauthorized_app' &&
            details?.action === 'file_closed_require_new' &&
            details?.object_class === 'File Upload';
        if (isFileUploadPreExistingBlock && details?.fileName) {
            const recentDup = await Violation.findOne({
                sessionId,
                type: 'unauthorized_app',
                'details.action': 'file_closed_require_new',
                'details.fileName': details.fileName,
                timestamp: { $gte: new Date(timestamp.getTime() - 15000) }
            });
            if (recentDup) {
                return res.status(200).json({ ...recentDup.toObject(), duplicate: true });
            }
        }

        const newViolation = new Violation({
            _id: id, eventId, deliveryFingerprint, sessionId, source, type: req.body.type, severity: numericSeverity, timestamp,
            receivedAt, receivedLate: session.status !== 'active' || Boolean(session.endTime && receivedAt > session.endTime), details,
            reviewed: false, decision: 'pending'
        });
        await newViolation.validate();

        // Process screenshot file if provided (skip blank post-dialog screenshots for blocked File Upload attempts)
        const screenshotFile = (req.files && req.files['screenshot'] && req.files['screenshot'][0]) || req.file;
        if (screenshotFile && screenshotFile.fieldname === 'screenshot' && !isFileUploadPreExistingBlock) {
            const uniqueFilename = `screenshot-${randomUUID()}-${path.basename(screenshotFile.originalname || 'snapshot.jpg')}`;
            const saved = await storageService.save(screenshotFile.buffer, uniqueFilename, 'screenshots');
            uploadedAssets.push(saved.path || saved.url);
            newViolation.screenshotPath = saved.url;
        }

        // Process audio evidence file if provided
        const audioFile = req.files && req.files['audio'] && req.files['audio'][0];
        if (audioFile) {
            const uniqueAudioFilename = `voice-${randomUUID()}-${path.basename(audioFile.originalname || 'voice_clip.wav')}`;
            const savedAudio = await storageService.save(audioFile.buffer, uniqueAudioFilename, 'audio_clips');
            uploadedAssets.push(savedAudio.path || savedAudio.url);
            newViolation.audioPath = savedAudio.url;
            newViolation.details = { ...newViolation.details, audioPath: savedAudio.url };
        }
        // Re-check session window only if file uploads took wall-clock time
        if (uploadedAssets.length > 0) {
            session = await Session.findById(sessionId);
            if (!session) return res.status(404).json({ error: 'Exam session not found' });
            windowError = eventWindowError(session, timestamp.getTime());
            if (windowError) return res.status(windowError.status).json({ error: windowError.error });
            newViolation.receivedLate = session.status !== 'active' || Boolean(session.endTime && receivedAt > session.endTime);
        }

        let savedViolation;
        try {
            savedViolation = await newViolation.save();
        } catch (err) {
            if (err.code !== 11000) throw err;
            // Two retries may race; the unique _id lets only one commit.
            const duplicate = await Violation.findById(id);
            if (!duplicate) throw err;
            if (!sameEvent(duplicate)) return res.status(400).json({ error: 'eventId was already used for a different event' });
            return res.status(200).json({ ...duplicate.toObject(), duplicate: true });
        }
        committed = true;

        // Respond immediately to candidate with HTTP 201 so client connection is freed in milliseconds
        res.status(201).json(savedViolation);

        // Execute WebSocket broadcast and risk score update asynchronously in background
        if (!savedViolation.receivedLate) {
            setImmediate(async () => {
                try {
                    const io = req.app.locals.io;
                    if (io) {
                        broadcastViolation(io, { ...savedViolation.toObject(), examId: session.examId });
                        const scoreData = await calculateRiskScore(savedViolation.sessionId);
                        broadcastRiskScoreUpdate(io, savedViolation.sessionId, scoreData.riskScore);
                    }
                } catch (bgErr) {
                    console.error('[Violation Pipeline] Background risk calculation / broadcast error:', bgErr);
                }
            });
        }
    } catch (err) {
        console.error('Error saving violation:', err);
        if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: 'Invalid event data' });
        res.status(503).json({ error: 'Evidence could not be saved; retry later' });
    } finally {
        if (!committed) {
            await Promise.allSettled(uploadedAssets.map(asset => storageService.delete(asset)));
        }
    }
});

// GET /violations — Get all violations (Teacher-facing, protected)
router.get('/violations', requireAuth, async (req, res) => {
    try {
        const query = {};
        const activeOnly = req.query.active === 'true';
        if (activeOnly) {
            const { autoExpireFinishedExams } = require('../utils/examLifecycle');
            await autoExpireFinishedExams(req.app.locals.io);
        }
        if (req.query.reviewed !== undefined) {
            query.reviewed = req.query.reviewed === 'true';
        }

        const currentTeacherId = req.teacher?.teacherId ? String(req.teacher.teacherId) : null;
        const isAdmin = req.teacher?.role === 'admin' || req.teacher?.role === 'super_admin';

        // Enforce teacher isolation: only return violations from exams owned by this teacher
        let myCodes = null;
        if (!isAdmin) {
            if (!currentTeacherId) return res.json([]);
            const myExams = await Exam.find({ createdBy: currentTeacherId, ...(activeOnly ? { status: 'active' } : {}) }).select('examCode examId _id').lean();
            myCodes = [];
            myExams.forEach(e => {
                if (e.examCode) myCodes.push(exactCaseInsensitiveRegex(e.examCode));
                if (e.examId) myCodes.push(exactCaseInsensitiveRegex(e.examId));
                if (e._id) myCodes.push(e._id.toString());
            });

            if (myCodes.length === 0) {
                return res.json([]);
            }

            if (!activeOnly) {
                const mySessions = await Session.find({ examId: { $in: myCodes } }).select('_id').lean();
                const mySessionIds = [];
                mySessions.forEach(s => {
                    mySessionIds.push(String(s._id));
                });

                if (mySessionIds.length === 0) {
                    return res.json([]);
                }
                query.sessionId = { $in: mySessionIds };
            }
        }

        let sessionById = null;
        if (activeOnly) {
            // A session can remain marked active after its exam ended. The exam
            // lifecycle, rather than that stale session flag, defines Live.
            if (!myCodes) {
                const activeExams = await Exam.find({ status: 'active' }).select('examCode examId _id').lean();
                myCodes = activeExams.flatMap(exam => [exam.examCode, exam.examId, String(exam._id)]
                    .filter(Boolean).map(code => new RegExp('^' + code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i')));
            }
            if (myCodes.length === 0) return res.json([]);
            const sessionFilter = { examId: { $in: myCodes } };
            if (req.query.examId) {
                if (typeof req.query.examId !== 'string') return res.status(400).json({ error: 'Invalid exam filter' });
                const code = req.query.examId.trim();
                if (!myCodes.some(value => value instanceof RegExp ? value.test(code) : String(value).toUpperCase() === code.toUpperCase())) return res.json([]);
                sessionFilter.examId = new RegExp('^' + code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
            }
            const activeSessions = await Session.find(sessionFilter).select('_id examId').lean();
            const activeSessionIds = [];
            sessionById = new Map();
            activeSessions.forEach(session => {
                [session._id].forEach(id => {
                    const key = String(id);
                    activeSessionIds.push(key);
                    sessionById.set(key, session);
                });
            });
            if (activeSessionIds.length === 0) return res.json([]);
            if (req.query.sessionId) {
                if (typeof req.query.sessionId !== 'string') return res.status(400).json({ error: 'Invalid candidate filter' });
                const selectedId = req.query.sessionId;
                if (!sessionById.has(selectedId)) return res.json([]);
                activeSessionIds.splice(0, activeSessionIds.length, selectedId);
            }
            query.sessionId = { $in: activeSessionIds };
        }

        const violations = await Violation.find(query).sort({ timestamp: -1 });
        const result = activeOnly ? violations.map(violation => ({
            ...violation.toObject(),
            examId: sessionById.get(String(violation.sessionId))?.examId || null
        })) : violations;
        res.json(result);
    } catch (err) {
        console.error('Error fetching all violations:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET /violations/priority-queue — Priority Queue for Cross-Student Unreviewed Violations (Teacher-facing, protected)
router.get('/violations/priority-queue', requireAuth, async (req, res) => {
    try {
        const { autoExpireFinishedExams } = require('../utils/examLifecycle');
        await autoExpireFinishedExams(req.app.locals.io);

        const currentTeacherId = req.teacher?.teacherId ? String(req.teacher.teacherId) : null;
        const isAdmin = req.teacher?.role === 'admin' || req.teacher?.role === 'super_admin';

        // Find currently active exams (scoped by teacher RBAC)
        const activeExamFilter = { status: 'active' };
        if (!isAdmin) {
            if (!currentTeacherId) return res.json([]);
            activeExamFilter.createdBy = currentTeacherId;
        }

        const activeExams = await Exam.find(activeExamFilter).select('examCode examId _id').lean();
        const activeExamCodes = [];
        activeExams.forEach(e => {
            if (e.examCode) activeExamCodes.push(exactCaseInsensitiveRegex(e.examCode));
            if (e.examId) activeExamCodes.push(exactCaseInsensitiveRegex(e.examId));
        });

        // If no exams are active, return empty priority queue immediately
        if (activeExamCodes.length === 0) {
            return res.json([]);
        }

        // Include sessions from currently active exams
        const statusCondition = {
            $or: [
                { status: 'active' },
                { 
                    status: { $in: ['terminated', 'completed'] }, 
                    startTime: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } 
                }
            ]
        };

        const sessionFilter = { 
            ...statusCondition,
            examId: { $in: activeExamCodes }
        };

        if (req.query.examId) {
            const requestedCode = req.query.examId.trim();
            const matchesActive = activeExamCodes.some(r => r.test(requestedCode));
            if (!matchesActive) {
                return res.json([]);
            }
            sessionFilter.examId = exactCaseInsensitiveRegex(requestedCode);
        }

        // 1. Fetch relevant sessions (scoped to active exams and optional examId filter)
        const activeSessions = await Session.find(sessionFilter).lean();
        
        if (activeSessions.length === 0) {
            return res.json([]);
        }

        const activeSessionMap = new Map();
        activeSessions.forEach(s => {
            activeSessionMap.set(String(s._id), s);
        });

        const activeSessionIds = Array.from(activeSessionMap.keys());
        
        let violationQuery = { 
            reviewed: { $ne: true },
            sessionId: { $in: activeSessionIds }
        };

        // 2. Fetch unreviewed violations sorted by severity descending, then timestamp descending
        const rawViolations = await Violation.find(violationQuery)
            .sort({ severity: -1, timestamp: -1 })
            .lean();

        // 4. Enrich with student details for immediate display
        const enrichedViolations = rawViolations.map(v => {
            const session = activeSessionMap.get(String(v.sessionId));
            return {
                ...v,
                studentName: session?.studentName || 'Candidate',
                rollNumber: session?.rollNumber || 'N/A',
                examId: session?.examId || 'Unknown'
            };
        });

        res.json(enrichedViolations);
    } catch (err) {
        console.error('Error fetching priority queue violations:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET /violations/:sessionId — Get violations for specific session (Teacher-facing, protected)
router.get('/violations/:sessionId', requireAuth, requireOwnedSession, async (req, res) => {
    try {
        const query = { sessionId: req.params.sessionId };
        if (req.query.reviewed !== undefined) {
            query.reviewed = req.query.reviewed === 'true';
        }
        const violations = await Violation.find(query).sort({ timestamp: -1 });
        res.json(violations);
    } catch (err) {
        console.error('Error fetching session violations:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// PATCH /violations/:violationId/review — Review a violation (Teacher-facing, protected)
router.patch('/violations/:violationId/review', requireAuth, requireOwnedViolation, async (req, res) => {
    try {
        const { reviewed, reviewNote, decision } = req.body;
        
        if (!['confirmed', 'dismissed', 'pending'].includes(decision)) {
            return res.status(400).json({ error: 'Invalid decision. Must be confirmed, dismissed, or pending.' });
        }

        const updateData = {
            reviewed: reviewed !== undefined ? Boolean(reviewed) : true,
            decision: decision,
            reviewNote: reviewNote !== undefined ? String(reviewNote) : "",
            reviewedAt: new Date()
        };

        const updatedViolation = await Violation.findByIdAndUpdate(
            req.params.violationId,
            updateData,
            { new: true }
        );

        if (!updatedViolation) {
            return res.status(404).json({ error: 'Violation not found' });
        }

        const io = req.app.locals.io;
        
        // Broadcast violation review event live over WebSockets
        broadcastViolationReview(io, {
            violationId: updatedViolation._id,
            sessionId: updatedViolation.sessionId,
            reviewed: updatedViolation.reviewed,
            decision: updatedViolation.decision,
            reviewNote: updatedViolation.reviewNote,
            reviewedAt: updatedViolation.reviewedAt,
            violationDoc: updatedViolation
        });

        // Recalculate & broadcast risk score
        try {
            const scoreData = await calculateRiskScore(updatedViolation.sessionId);
            broadcastRiskScoreUpdate(io, updatedViolation.sessionId, scoreData.riskScore);
        } catch (scoreErr) {
            console.error('Failed to recalculate risk score:', scoreErr);
        }

        // Record Teacher Action in Audit Log
        const { logTeacherAction } = require('../utils/auditLogger');
        await logTeacherAction(req, {
            action: 'VIOLATION_REVIEWED',
            targetType: 'violation',
            targetId: updatedViolation._id,
            targetSummary: `Reviewed violation [${updatedViolation.type}]: Decision = ${decision.toUpperCase()}${reviewNote ? ` ("${reviewNote}")` : ''}`,
            details: {
                sessionId: updatedViolation.sessionId,
                violationType: updatedViolation.type,
                severity: updatedViolation.severity,
                decision,
                reviewNote
            }
        });

        res.json({
            message: 'Violation reviewed successfully',
            violation: updatedViolation
        });
    } catch (err) {
        console.error('Error reviewing violation:', err);
        res.status(500).json({ error: 'Failed to review violation', details: err.message });
    }
});

module.exports = router;
