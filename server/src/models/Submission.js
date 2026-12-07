const mongoose = require('mongoose');

const submissionSchema = new mongoose.Schema({
    sessionId: { type: String, required: true },
    submissionType: { type: String, enum: ['text', 'file', 'both'], default: 'text' },
    answerText: { type: String, default: '' },
    filename: { type: String, default: null },
    filePath: { type: String, default: null },
    fileSize: { type: Number, default: 0 },
    diagramPath: { type: String, default: null },
    reviewStatus: {
        type: String,
        enum: ['ungraded', 'graded', 'incomplete', 'flagged'],
        default: 'ungraded'
    },
    marks: { type: String, default: '' },
    teacherNote: { type: String, default: '' },
    reviewedBy: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    uploadedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Submission', submissionSchema);
