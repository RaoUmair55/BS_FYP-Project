import React, { useEffect, useState, useMemo } from 'react';
import {
    FileCheck2,
    Search,
    RefreshCw,
    FileText,
    Download,
    ExternalLink,
    CheckCircle2,
    Clock,
    AlertCircle,
    Flag,
    ChevronDown,
    ChevronRight,
    Save,
    Image as ImageIcon,
    Copy,
    Check
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { assetUrl } from '../services/api';
import notify from '../utils/notify';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const STATUS_META = {
    ungraded: { label: 'Ungraded', color: 'var(--text-muted)', bg: 'var(--bg-muted)', icon: Clock },
    graded: { label: 'Graded', color: 'var(--success)', bg: 'var(--success-soft)', icon: CheckCircle2 },
    incomplete: { label: 'Left Undone', color: 'var(--warning)', bg: 'var(--warning-soft)', icon: AlertCircle },
    flagged: { label: 'Flagged', color: 'var(--danger)', bg: 'var(--danger-soft)', icon: Flag }
};

export default function SubmissionsView() {
    const { authFetch } = useAuth();
    const [exams, setExams] = useState([]);
    const [submissions, setSubmissions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedExam, setSelectedExam] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedId, setExpandedId] = useState(null);
    const [drafts, setDrafts] = useState({});
    const [savingId, setSavingId] = useState(null);
    const [copiedId, setCopiedId] = useState(null);

    const fetchSubmissions = async () => {
        setLoading(true);
        try {
            const res = await authFetch(`${API_BASE}/submissions`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const list = Array.isArray(data.submissions) ? data.submissions : [];
            setExams(Array.isArray(data.exams) ? data.exams : []);
            setSubmissions(list);
            const initDrafts = {};
            for (const sub of list) {
                initDrafts[sub._id] = {
                    reviewStatus: sub.reviewStatus || 'ungraded',
                    marks: sub.marks || '',
                    teacherNote: sub.teacherNote || ''
                };
            }
            setDrafts(initDrafts);
        } catch (err) {
            console.error('Failed to load submissions:', err);
            notify.error('Could not load submissions', 'Please refresh and try again.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchSubmissions();
    }, []);

    const filteredSubmissions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return submissions.filter((sub) => {
            if (selectedExam !== 'all' && sub.examCode !== selectedExam) return false;
            const st = sub.reviewStatus || 'ungraded';
            if (statusFilter !== 'all' && st !== statusFilter) return false;
            if (q) {
                const hay = `${sub.studentName || ''} ${sub.rollNumber || ''} ${sub.examCode || ''} ${sub.examTitle || ''} ${sub.teacherNote || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [submissions, selectedExam, statusFilter, searchQuery]);

    const groupedByExam = useMemo(() => {
        const map = new Map();
        for (const sub of filteredSubmissions) {
            const key = sub.examCode || 'UNKNOWN';
            if (!map.has(key)) {
                map.set(key, {
                    examCode: key,
                    examTitle: sub.examTitle || key,
                    items: []
                });
            }
            map.get(key).items.push(sub);
        }
        return Array.from(map.values());
    }, [filteredSubmissions]);

    const stats = useMemo(() => {
        let graded = 0;
        let ungraded = 0;
        let incomplete = 0;
        let flagged = 0;
        for (const s of submissions) {
            const st = s.reviewStatus || 'ungraded';
            if (st === 'graded') graded++;
            else if (st === 'incomplete') incomplete++;
            else if (st === 'flagged') flagged++;
            else ungraded++;
        }
        return { total: submissions.length, graded, ungraded, incomplete, flagged };
    }, [submissions]);

    const updateDraft = (id, field, value) => {
        setDrafts((prev) => ({
            ...prev,
            [id]: {
                ...(prev[id] || { reviewStatus: 'ungraded', marks: '', teacherNote: '' }),
                [field]: value
            }
        }));
    };

    const handleSaveEvaluation = async (sub) => {
        const id = sub._id;
        const draft = drafts[id] || { reviewStatus: 'ungraded', marks: '', teacherNote: '' };
        setSavingId(id);
        try {
            const res = await authFetch(`${API_BASE}/submissions/${id}/review`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(draft)
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || `HTTP ${res.status}`);
            }
            const data = await res.json();
            setSubmissions((prev) =>
                prev.map((item) =>
                    item._id === id
                        ? {
                              ...item,
                              reviewStatus: data.submission.reviewStatus,
                              marks: data.submission.marks,
                              teacherNote: data.submission.teacherNote,
                              reviewedBy: data.submission.reviewedBy,
                              reviewedAt: data.submission.reviewedAt
                          }
                        : item
                )
            );
            notify.success('Evaluation saved', `${sub.studentName} (${sub.rollNumber}) updated.`);
        } catch (err) {
            notify.error('Failed to save evaluation', err.message || 'Please try again.');
        } finally {
            setSavingId(null);
        }
    };

    const handleDownloadAttachment = async (sub) => {
        try {
            const res = await authFetch(`${API_BASE}/submissions/${sub._id}/file`);
            if (!res.ok) throw new Error(`Download failed (${res.status})`);
            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = sub.filename || 'submission';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => window.URL.revokeObjectURL(url), 1000);
        } catch (err) {
            notify.error('Download failed', err.message);
        }
    };

    const handleCopyText = (text, id) => {
        navigator.clipboard?.writeText(text || '');
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1800);
    };

    const handleExportCSV = () => {
        if (filteredSubmissions.length === 0) {
            notify.error('Nothing to export', 'No submissions match your current filters.');
            return;
        }
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const headers = [
            'Exam Code',
            'Exam Title',
            'Student Name',
            'Roll Number',
            'Submitted At',
            'Review Status',
            'Marks',
            'Teacher Note',
            'Typed Answer',
            'Diagram Included',
            'Attached File',
            'Auto-Submitted'
        ];
        const rows = filteredSubmissions.map((sub) => [
            sub.examCode || '',
            sub.examTitle || '',
            sub.studentName || '',
            sub.rollNumber || '',
            sub.uploadedAt ? new Date(sub.uploadedAt).toISOString() : '',
            (STATUS_META[sub.reviewStatus || 'ungraded']?.label) || 'Ungraded',
            sub.marks || '',
            sub.teacherNote || '',
            sub.answerText ? 'Yes' : 'No',
            sub.diagramPath ? 'Yes' : 'No',
            sub.filename || '',
            sub.autoSubmitted ? 'Yes' : 'No'
        ].map(esc).join(','));

        const csvContent = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        const suffix = selectedExam !== 'all' ? selectedExam : 'All_Exams';
        a.href = url;
        a.download = `IntegrityFlow_Marks_${suffix}_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => window.URL.revokeObjectURL(url), 1000);
        notify.success('Marks exported', `Downloaded CSV for ${filteredSubmissions.length} submission(s).`);
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                    <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '9px' }}>
                        <FileCheck2 size={21} color="var(--primary)" />
                        <span>Candidate Submissions &amp; Grading</span>
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                        Review student answers, diagrams, and attachments by exam, and assign marks or notes.
                    </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        className="md-btn md-btn-primary"
                        onClick={handleExportCSV}
                        disabled={loading || filteredSubmissions.length === 0}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                        <Download size={14} />
                        <span>Export Marks CSV</span>
                    </button>
                    <button
                        type="button"
                        className="md-btn md-btn-outlined"
                        onClick={fetchSubmissions}
                        disabled={loading}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                        <RefreshCw size={14} className={loading ? 'spin' : ''} />
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            {/* Summary Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--text-main)' }} className="tabular-nums">{stats.total}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Total Submissions</div>
                </div>
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--success)' }} className="tabular-nums">{stats.graded}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Graded</div>
                </div>
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--primary)' }} className="tabular-nums">{stats.ungraded}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Pending Review</div>
                </div>
                <div style={{ padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
                    <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--warning)' }} className="tabular-nums">{stats.incomplete + stats.flagged}</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Left Undone / Flagged</div>
                </div>
            </div>

            {/* Filters Bar */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
                    <Search size={15} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                    <input
                        type="text"
                        placeholder="Search student, roll #, exam, note..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '8px 12px 8px 34px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color)',
                            background: 'var(--bg-surface)',
                            color: 'var(--text-main)',
                            fontSize: '13px',
                            outline: 'none'
                        }}
                    />
                </div>

                <select
                    value={selectedExam}
                    onChange={(e) => setSelectedExam(e.target.value)}
                    style={{
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-main)',
                        fontSize: '13px',
                        fontWeight: 500
                    }}
                >
                    <option value="all">All Exams ({submissions.length})</option>
                    {exams.map((ex) => (
                        <option key={ex.examCode} value={ex.examCode}>
                            {ex.examCode} · {ex.title} ({ex.submissionCount})
                        </option>
                    ))}
                </select>

                <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    style={{
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-main)',
                        fontSize: '13px',
                        fontWeight: 500
                    }}
                >
                    <option value="all">All Review Statuses</option>
                    <option value="ungraded">Ungraded</option>
                    <option value="graded">Graded</option>
                    <option value="incomplete">Left Undone / Incomplete</option>
                    <option value="flagged">Flagged</option>
                </select>
            </div>

            {/* Main Content */}
            {loading ? (
                <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    Loading candidate submissions...
                </div>
            ) : groupedByExam.length === 0 ? (
                <div style={{ padding: '56px 24px', textAlign: 'center', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-muted)' }}>
                    <FileCheck2 size={36} style={{ marginBottom: '10px', opacity: 0.45 }} />
                    <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>
                        No submissions match your filters
                    </div>
                    <div style={{ fontSize: '13px' }}>
                        Student submissions appear here automatically as soon as candidates submit their exams.
                    </div>
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {groupedByExam.map((group) => (
                        <section
                            key={group.examCode}
                            style={{
                                border: '1px solid var(--border-color)',
                                borderRadius: '12px',
                                background: 'var(--bg-surface)',
                                overflow: 'hidden'
                            }}
                        >
                            {/* Exam Group Header */}
                            <div style={{
                                padding: '12px 16px',
                                background: 'var(--bg-muted)',
                                borderBottom: '1px solid var(--border-color)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                flexWrap: 'wrap'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-main)' }}>
                                        {group.examTitle}
                                    </span>
                                    <span style={{
                                        fontSize: '11.5px',
                                        fontWeight: 600,
                                        padding: '2px 8px',
                                        borderRadius: '6px',
                                        background: 'var(--primary-soft)',
                                        color: 'var(--primary)'
                                    }}>
                                        {group.examCode}
                                    </span>
                                </div>
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                    {group.items.length} submission{group.items.length === 1 ? '' : 's'}
                                </span>
                            </div>

                            {/* Student Submission Rows */}
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                {group.items.map((sub, idx) => {
                                    const isOpen = expandedId === sub._id;
                                    const meta = STATUS_META[sub.reviewStatus || 'ungraded'] || STATUS_META.ungraded;
                                    const StatusIcon = meta.icon;
                                    const draft = drafts[sub._id] || { reviewStatus: 'ungraded', marks: '', teacherNote: '' };
                                    const diagramUrl = sub.diagramPath
                                        ? assetUrl(sub.diagramPath.startsWith('http') ? sub.diagramPath : `${API_BASE}${sub.diagramPath}`)
                                        : null;

                                    return (
                                        <div
                                            key={sub._id}
                                            style={{
                                                borderTop: idx === 0 ? 'none' : '1px solid var(--border-color)'
                                            }}
                                        >
                                            {/* Row Summary Header */}
                                            <div
                                                onClick={() => setExpandedId(isOpen ? null : sub._id)}
                                                style={{
                                                    padding: '13px 16px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: '12px',
                                                    flexWrap: 'wrap',
                                                    cursor: 'pointer',
                                                    background: isOpen ? 'var(--bg-base)' : 'transparent'
                                                }}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '220px' }}>
                                                    {isOpen ? <ChevronDown size={16} color="var(--text-muted)" /> : <ChevronRight size={16} color="var(--text-muted)" />}
                                                    <div>
                                                        <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-main)' }}>
                                                            {sub.studentName} <span style={{ fontWeight: 500, color: 'var(--text-muted)', fontSize: '12.5px' }}>({sub.rollNumber})</span>
                                                        </div>
                                                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                            <span>Submitted {sub.uploadedAt ? new Date(sub.uploadedAt).toLocaleString() : 'N/A'}</span>
                                                            {sub.answerText && <span>· Typed Answer</span>}
                                                            {sub.diagramPath && <span>· Diagram</span>}
                                                            {sub.filePath && <span>· File</span>}
                                                            {sub.autoSubmitted && <span style={{ color: 'var(--warning)', fontWeight: 600 }}>· Auto-Submitted</span>}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                    {sub.marks && (
                                                        <span style={{
                                                            padding: '3px 9px',
                                                            borderRadius: '6px',
                                                            fontSize: '12px',
                                                            fontWeight: 700,
                                                            background: 'var(--primary-soft)',
                                                            color: 'var(--primary)'
                                                        }}>
                                                            Marks: {sub.marks}
                                                        </span>
                                                    )}
                                                    <span style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '5px',
                                                        padding: '4px 10px',
                                                        borderRadius: '9999px',
                                                        fontSize: '11.5px',
                                                        fontWeight: 600,
                                                        background: meta.bg,
                                                        color: meta.color
                                                    }}>
                                                        <StatusIcon size={12} />
                                                        {meta.label}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Expanded Details + Grading Panel */}
                                            {isOpen && (
                                                <div style={{
                                                    padding: '16px 20px 20px',
                                                    background: 'var(--bg-base)',
                                                    borderTop: '1px solid var(--border-color)',
                                                    display: 'grid',
                                                    gridTemplateColumns: 'minmax(0, 1.4fr) minmax(260px, 1fr)',
                                                    gap: '16px'
                                                }}>
                                                    {/* Left: Student's Work */}
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                        {sub.answerText && (
                                                            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '12px 14px' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-main)' }}>Typed Answer</span>
                                                                    <button
                                                                        type="button"
                                                                        className="md-btn md-btn-sm md-btn-outlined"
                                                                        onClick={() => handleCopyText(sub.answerText, sub._id)}
                                                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', padding: '3px 8px' }}
                                                                    >
                                                                        {copiedId === sub._id ? <Check size={12} /> : <Copy size={12} />}
                                                                        <span>{copiedId === sub._id ? 'Copied' : 'Copy'}</span>
                                                                    </button>
                                                                </div>
                                                                <div style={{ whiteSpace: 'pre-wrap', fontSize: '13px', lineHeight: 1.6, color: 'var(--text-main)', maxHeight: '260px', overflowY: 'auto' }}>
                                                                    {sub.answerText}
                                                                </div>
                                                            </div>
                                                        )}

                                                        {diagramUrl && (
                                                            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '12px 14px' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-main)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                                        <ImageIcon size={14} color="var(--primary)" /> Diagram Whiteboard
                                                                    </span>
                                                                    <a
                                                                        href={diagramUrl}
                                                                        target="_blank"
                                                                        rel="noreferrer"
                                                                        className="md-btn md-btn-sm md-btn-outlined"
                                                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', textDecoration: 'none' }}
                                                                    >
                                                                        <ExternalLink size={12} /> Open Full Size
                                                                    </a>
                                                                </div>
                                                                <div style={{ background: '#FFFFFF', borderRadius: '6px', border: '1px solid var(--border-color)', padding: '6px' }}>
                                                                    <img
                                                                        src={diagramUrl}
                                                                        alt="Candidate whiteboard diagram"
                                                                        style={{ maxWidth: '100%', maxHeight: '280px', objectFit: 'contain', display: 'block', margin: '0 auto' }}
                                                                    />
                                                                </div>
                                                            </div>
                                                        )}

                                                        {(sub.filePath || sub.filename) && (
                                                            <div style={{
                                                                background: 'var(--bg-surface)',
                                                                border: '1px solid var(--border-color)',
                                                                borderRadius: '8px',
                                                                padding: '10px 14px',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'space-between',
                                                                gap: '10px',
                                                                flexWrap: 'wrap'
                                                            }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                    <FileText size={16} color="var(--primary)" />
                                                                    <div>
                                                                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>{sub.filename || 'Attached File'}</div>
                                                                        {sub.fileSize > 0 && <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{(sub.fileSize / 1024).toFixed(1)} KB</div>}
                                                                    </div>
                                                                </div>
                                                                {sub.filePath && (
                                                                    <button
                                                                        type="button"
                                                                        className="md-btn md-btn-sm md-btn-primary"
                                                                        onClick={() => handleDownloadAttachment(sub)}
                                                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px' }}
                                                                    >
                                                                        <Download size={13} /> Download File
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Right: Examiner Marks & Notes */}
                                                    <div style={{
                                                        background: 'var(--bg-surface)',
                                                        border: '1px solid var(--border-color)',
                                                        borderRadius: '10px',
                                                        padding: '14px 16px',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        gap: '12px',
                                                        alignSelf: 'start'
                                                    }}>
                                                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-main)' }}>
                                                            Examiner Evaluation
                                                        </div>

                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '5px' }}>
                                                                Status
                                                            </label>
                                                            <select
                                                                value={draft.reviewStatus}
                                                                onChange={(e) => updateDraft(sub._id, 'reviewStatus', e.target.value)}
                                                                style={{
                                                                    width: '100%',
                                                                    padding: '8px 10px',
                                                                    borderRadius: '8px',
                                                                    border: '1px solid var(--border-color)',
                                                                    background: 'var(--bg-base)',
                                                                    color: 'var(--text-main)',
                                                                    fontSize: '13px'
                                                                }}
                                                            >
                                                                <option value="ungraded">Ungraded</option>
                                                                <option value="graded">Graded</option>
                                                                <option value="incomplete">Left Undone / Incomplete</option>
                                                                <option value="flagged">Flagged for Review</option>
                                                            </select>
                                                        </div>

                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '5px' }}>
                                                                Marks / Grade
                                                            </label>
                                                            <input
                                                                type="text"
                                                                placeholder="e.g. 42/50 or A"
                                                                maxLength={40}
                                                                value={draft.marks}
                                                                onChange={(e) => updateDraft(sub._id, 'marks', e.target.value)}
                                                                style={{
                                                                    width: '100%',
                                                                    padding: '8px 10px',
                                                                    borderRadius: '8px',
                                                                    border: '1px solid var(--border-color)',
                                                                    background: 'var(--bg-base)',
                                                                    color: 'var(--text-main)',
                                                                    fontSize: '13px'
                                                                }}
                                                            />
                                                        </div>

                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '5px' }}>
                                                                Teacher Note
                                                            </label>
                                                            <textarea
                                                                rows={3}
                                                                placeholder="e.g. Clear diagram, Q3 left undone..."
                                                                maxLength={1000}
                                                                value={draft.teacherNote}
                                                                onChange={(e) => updateDraft(sub._id, 'teacherNote', e.target.value)}
                                                                style={{
                                                                    width: '100%',
                                                                    padding: '8px 10px',
                                                                    borderRadius: '8px',
                                                                    border: '1px solid var(--border-color)',
                                                                    background: 'var(--bg-base)',
                                                                    color: 'var(--text-main)',
                                                                    fontSize: '13px',
                                                                    resize: 'vertical'
                                                                }}
                                                            />
                                                        </div>

                                                        <button
                                                            type="button"
                                                            className="md-btn md-btn-primary"
                                                            onClick={() => handleSaveEvaluation(sub)}
                                                            disabled={savingId === sub._id}
                                                            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', width: '100%' }}
                                                        >
                                                            <Save size={14} />
                                                            <span>{savingId === sub._id ? 'Saving...' : 'Save Evaluation'}</span>
                                                        </button>

                                                        {sub.reviewedAt && (
                                                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                                Last updated by {sub.reviewedBy || 'Examiner'} · {new Date(sub.reviewedAt).toLocaleString()}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
