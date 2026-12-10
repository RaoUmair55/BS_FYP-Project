import React, { useState, useEffect } from 'react';
import {
    FileText, Plus, Play, CheckCircle, Clock, Users, X, AlertCircle, Eye, BarChart2,
    Radio, Trash2, Lock, Unlock, Sparkles, Send, Globe, Building2, Settings,
    Smartphone, Monitor, AlertTriangle, Code2, Terminal, FileSpreadsheet, Calculator, Cpu
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import notify from '../utils/notify';
import ModalPortal from './ModalPortal';
import './Components.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const SOFTWARE_PRESETS = [
    { id: 'vscode', name: 'Visual Studio Code', executable: 'code.exe', category: 'IDE & Coding', Icon: Code2 },
    { id: 'codeblocks', name: 'Code::Blocks', executable: 'codeblocks.exe', category: 'IDE & Coding', Icon: Terminal },
    { id: 'devcpp', name: 'Dev-C++', executable: 'devcpp.exe', category: 'IDE & Coding', Icon: Terminal },
    { id: 'clion', name: 'CLion (C/C++)', executable: 'clion64.exe', category: 'IDE & Coding', Icon: Code2 },
    { id: 'pycharm', name: 'PyCharm', executable: 'pycharm64.exe', category: 'IDE & Coding', Icon: Code2 },
    { id: 'notepadpp', name: 'Notepad++', executable: 'notepad++.exe', category: 'IDE & Coding', Icon: FileText },
    { id: 'eclipse', name: 'Eclipse IDE', executable: 'eclipse.exe', category: 'IDE & Coding', Icon: Code2 },
    { id: 'intellij', name: 'IntelliJ IDEA', executable: 'idea64.exe', category: 'IDE & Coding', Icon: Code2 },
    { id: 'winword', name: 'Microsoft Word', executable: 'winword.exe', category: 'Office & Text', Icon: FileText },
    { id: 'excel', name: 'Microsoft Excel', executable: 'excel.exe', category: 'Office & Text', Icon: FileSpreadsheet },
    { id: 'notepad', name: 'Windows Notepad', executable: 'notepad.exe', category: 'Office & Text', Icon: FileText },
    { id: 'calc', name: 'Windows Calculator', executable: 'CalculatorApp.exe', category: 'Math & Tools', Icon: Calculator },
    { id: 'matlab', name: 'MATLAB', executable: 'matlab.exe', category: 'Math & Tools', Icon: Cpu }
];

export default function ExamManager({ onSelectExamForMonitoring, onSelectExamSummary, historyOnly = false }) {
    const { authFetch, teacher, accessToken, setShowAuthModal, demoLogin } = useAuth();
    const [exams, setExams] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showModal, setShowModal] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [activeTab, setActiveTab] = useState(historyOnly ? 'completed' : 'active');

    // Confirmation dialog state for ending an exam
    const [endExamModalData, setEndExamModalData] = useState(null); // { id, title }
    // Confirmation dialog state for deleting an exam
    const [deleteExamModalData, setDeleteExamModalData] = useState(null); // { id, title, code }

    useEffect(() => {
        setActiveTab(historyOnly ? 'completed' : 'active');
    }, [historyOnly]);

    useEffect(() => {
        if (!showModal && !endExamModalData && !deleteExamModalData) return;
        const onKeyDown = (e) => {
            if (e.key !== 'Escape') return;
            if (deleteExamModalData) setDeleteExamModalData(null);
            else if (endExamModalData) setEndExamModalData(null);
            else if (showModal && !submitting) setShowModal(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [showModal, endExamModalData, deleteExamModalData, submitting]);

    // Form state
    const [title, setTitle] = useState('');
    const [customCode, setCustomCode] = useState('');
    const [status, setStatus] = useState('active');
    const [scheduledStartAt, setScheduledStartAt] = useState('');
    const [examType, setExamType] = useState('online'); // 'online' | 'physical_lab'
    const [requireSecondaryCamera, setRequireSecondaryCamera] = useState(false);
    const [durationMinutes, setDurationMinutes] = useState(60);
    const [detectCellPhone, setDetectCellPhone] = useState(true);
    const [detectMultiplePersons, setDetectMultiplePersons] = useState(true);
    const [enforceAppWhitelist, setEnforceAppWhitelist] = useState(true);
    const [permittedFiles, setPermittedFiles] = useState('');
    const [detectLookingAway, setDetectLookingAway] = useState(true);
    const [autoTerminateRiskScore, setAutoTerminateRiskScore] = useState(80);

    // Allowed Applications state
    const [allowedApps, setAllowedApps] = useState([]);
    const [customAppName, setCustomAppName] = useState('');
    const [customAppExe, setCustomAppExe] = useState('');

    const [paperFile, setPaperFile] = useState(null);
    const [restrictToAllowedStudents, setRestrictToAllowedStudents] = useState(false);
    const [allowedRollNumbersText, setAllowedRollNumbersText] = useState('');
    const [formError, setFormError] = useState(null);

    const parseRollNumbers = (text) => {
        return [...new Set(
            String(text || '')
                .split(/[\r\n,;]+/)
                .map(s => s.trim().toUpperCase())
                .filter(s => s.length >= 2 && s.length <= 35 && !/^(ROLL|ROLL\s*NO|ROLL\s*NUMBER|REG|ID)$/i.test(s))
        )];
    };

    const handleRosterCsvImport = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const content = String(reader.result || '');
            // Support single-column CSV/TXT or multi-column CSV (extracts first column per line if commas exist)
            const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
            const extracted = lines.flatMap(line => {
                const cols = line.split(',').map(c => c.replace(/^"|"$/g, '').trim());
                return cols.length > 1 ? [cols[0]] : cols;
            });
            const merged = parseRollNumbers([allowedRollNumbersText, ...extracted].join('\n'));
            setAllowedRollNumbersText(merged.join('\n'));
        };
        reader.readAsText(file);
        e.target.value = '';
    };

    const togglePresetApp = (preset) => {
        setAllowedApps(prev => {
            const exists = prev.some(a => a.executable.toLowerCase() === preset.executable.toLowerCase());
            if (exists) {
                return prev.filter(a => a.executable.toLowerCase() !== preset.executable.toLowerCase());
            } else {
                return [...prev, {
                    id: preset.id,
                    name: preset.name,
                    executable: preset.executable,
                    category: preset.category
                }];
            }
        });
    };

    const handleAddCustomApp = () => {
        if (!customAppExe.trim()) return;
        let exe = customAppExe.trim().toLowerCase();
        if (!exe.endsWith('.exe')) {
            exe = `${exe}.exe`;
        }
        const name = customAppName.trim() || customAppExe.trim();

        if (allowedApps.some(a => a.executable.toLowerCase() === exe)) {
            return;
        }

        setAllowedApps(prev => [...prev, {
            id: `custom_${Date.now()}`,
            name,
            executable: exe,
            category: 'Custom Software'
        }]);

        setCustomAppName('');
        setCustomAppExe('');
    };

    const handleRemoveAllowedApp = (executable) => {
        setAllowedApps(prev => prev.filter(a => a.executable.toLowerCase() !== executable.toLowerCase()));
    };

    useEffect(() => {
        fetchExams();
        const interval = setInterval(fetchExams, 5000); // Polling every 5s
        return () => clearInterval(interval);
    }, [teacher, accessToken]);

    const fetchExams = async () => {
        if (!teacher && !accessToken) {
            setError('Examiner authentication required to view and manage exams.');
            setExams([]);
            setLoading(false);
            return;
        }

        try {
            const res = await authFetch(`${API_BASE}/exams`);
            if (res.status === 401) {
                setError('Examiner authentication required to view and manage exams.');
                setExams([]);
                return;
            }
            if (!res.ok) throw new Error('Failed to load exams');
            const data = await res.json();
            setExams(data);
            setError(null);
        } catch (err) {
            console.error('Error loading exams:', err);
            setError('Could not connect to backend server.');
        } finally {
            setLoading(false);
        }
    };

    const handleCreateExam = async (e) => {
        e.preventDefault();
        const cleanTitle = title.trim();
        if (!cleanTitle) {
            setFormError('Exam title is required.');
            return;
        }
        if (cleanTitle.length > 200) {
            setFormError('Exam title must be 200 characters or fewer.');
            return;
        }
        const cleanCode = customCode.trim().toUpperCase();
        if (cleanCode && (!/^[A-Z0-9-]{3,32}$/.test(cleanCode) || !/[A-Z0-9]/.test(cleanCode))) {
            setFormError('Custom exam code must be 3–32 letters, numbers, or hyphens.');
            return;
        }
        const parsedDuration = Number(durationMinutes);
        if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 720) {
            setFormError('Duration must be a whole number between 1 and 720 minutes.');
            return;
        }
        const parsedRiskThreshold = Number(autoTerminateRiskScore);
        if (!Number.isFinite(parsedRiskThreshold) || parsedRiskThreshold < 0 || parsedRiskThreshold > 100) {
            setFormError('Alert risk threshold must be a number between 0 and 100.');
            return;
        }

        setSubmitting(true);
        setFormError(null);

        try {
            const formData = new FormData();
            formData.append('title', cleanTitle);
            if (cleanCode) {
                formData.append('examCode', cleanCode);
            }
            formData.append('status', status);
            if (status === 'scheduled') {
                if (!scheduledStartAt) {
                    setFormError('Please select a scheduled start date and time.');
                    setSubmitting(false);
                    return;
                }
                const parsedDt = new Date(scheduledStartAt);
                if (Number.isNaN(parsedDt.getTime())) {
                    setFormError('Please enter a valid scheduled start date and time.');
                    setSubmitting(false);
                    return;
                }
                formData.append('scheduledStartAt', parsedDt.toISOString());
            }
            formData.append('examType', examType);
            formData.append('requireSecondaryCamera', String(requireSecondaryCamera));
            formData.append('durationMinutes', String(parsedDuration));
            formData.append('rules', JSON.stringify({
                detectCellPhone: examType === 'physical_lab' ? false : detectCellPhone,
                detectMultiplePersons: examType === 'physical_lab' ? false : detectMultiplePersons,
                enforceAppWhitelist,
                permittedFiles: permittedFiles.split(/\r?\n/).map(file => file.trim()).filter(Boolean),
                detectLookingAway: examType === 'physical_lab' ? false : detectLookingAway,
                autoTerminateRiskScore: parsedRiskThreshold
            }));

            if (paperFile) {
                formData.append('paper', paperFile);
            }
            formData.append('restrictToAllowedStudents', String(restrictToAllowedStudents));
            if (restrictToAllowedStudents) {
                const rolls = parseRollNumbers(allowedRollNumbersText);
                if (rolls.length === 0) {
                    setFormError('Please enter or import at least one allowed roll number, or allow Everyone.');
                    setSubmitting(false);
                    return;
                }
                formData.append('allowedRollNumbers', JSON.stringify(rolls));
            }

            formData.append('allowedApplications', JSON.stringify(allowedApps));

            const res = await authFetch(`${API_BASE}/exams`, {
                method: 'POST',
                body: formData
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Failed to create exam');
            }

            // Success
            notify.success('Exam Created', `${data.exam?.title || title} (${data.exam?.examCode || customCode || 'Ready'}) is ready.`);
            setTitle('');
            setCustomCode('');
            setStatus('active');
            setScheduledStartAt('');
            setExamType('online');
            setRequireSecondaryCamera(false);
            setPaperFile(null);
            setRestrictToAllowedStudents(false);
            setAllowedRollNumbersText('');
            setAllowedApps([]);
            setPermittedFiles('');
            setCustomAppName('');
            setCustomAppExe('');
            setShowModal(false);
            fetchExams();
        } catch (err) {
            setFormError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    const handleUpdateStatus = async (examId, newStatus) => {
        try {
            const res = await authFetch(`${API_BASE}/exams/${examId}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: newStatus })
            });
            if (res.ok) {
                fetchExams();
                notify.success(
                    newStatus === 'active' ? 'Exam Activated' : newStatus === 'completed' ? 'Exam Ended' : 'Status Updated',
                    `Exam status changed to ${newStatus}.`
                );
            } else {
                const data = await res.json().catch(() => ({}));
                notify.error('Status Update Failed', data.error || 'Could not update exam status.');
            }
        } catch (err) {
            console.error('Failed to update status:', err);
            notify.error('Status Update Failed', err.message || 'Network error while updating exam status.');
        } finally {
            setEndExamModalData(null);
        }
    };

    const handleDeleteExam = async (examId) => {
        try {
            const res = await authFetch(`${API_BASE}/exams/${examId}`, {
                method: 'DELETE'
            });
            if (res.ok) {
                fetchExams();
                notify.success('Exam Deleted', 'Exam and associated paper were removed.');
            } else {
                const data = await res.json().catch(() => ({}));
                notify.error('Delete Failed', data.error || 'Failed to delete exam.');
            }
        } catch (err) {
            console.error('Failed to delete exam:', err);
            notify.error('Delete Failed', err.message || 'Network error while deleting exam.');
        } finally {
            setDeleteExamModalData(null);
        }
    };

    const [releasingMap, setReleasingMap] = useState({});

    const handleReleasePaper = async (examId) => {
        if (!examId) return;
        setReleasingMap(prev => ({ ...prev, [examId]: true }));
        try {
            const res = await authFetch(`${API_BASE}/exams/${examId}/release-paper`, {
                method: 'POST'
            });
            if (res.ok) {
                fetchExams();
                notify.success('Question Paper Released', 'Candidates in the lobby can now view the exam paper.');
            } else {
                const data = await res.json().catch(() => ({}));
                notify.error('Paper Release Failed', data.error || 'Failed to release question paper.');
            }
        } catch (err) {
            console.error('Failed to release question paper:', err);
            notify.error('Paper Release Failed', err.message || 'Network error while releasing paper.');
        } finally {
            setReleasingMap(prev => ({ ...prev, [examId]: false }));
        }
    };

    const activeExams = exams.filter(e => e.status === 'active');
    const draftExams = exams.filter(e => e.status === 'draft' || e.status === 'scheduled');
    const completedExams = exams.filter(e => e.status === 'completed');
    const displayedExams = historyOnly ? completedExams : activeTab === 'active' ? activeExams : draftExams;

    return (
        <div className="exam-manager-container">
            <div className="section-header">
                <div>
                    <h2 className="md-title">{historyOnly ? 'Exam History' : 'Exams'}</h2>
                    <p className="md-subtitle">{historyOnly ? 'Review completed exams and candidate summaries' : 'Create exams and manage active sessions'}</p>
                </div>
                {!historyOnly && <button className="md-btn md-btn-primary" onClick={() => setShowModal(true)}>
                    <Plus size={18} />
                    <span>Create Exam</span>
                </button>}
            </div>

            {/* Material Design Tab Filter */}
            {!historyOnly && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                <div className="exam-tabs-bar" style={{ margin: 0 }}>
                    <button
                        className={`exam-tab-btn ${activeTab === 'active' ? 'active' : ''}`}
                        onClick={() => setActiveTab('active')}
                    >
                        <Radio size={16} />
                        <span>Active</span>
                        <span className="tab-count-pill">{activeExams.length}</span>
                    </button>
                    <button
                        className={`exam-tab-btn ${activeTab === 'draft' ? 'active' : ''}`}
                        onClick={() => setActiveTab('draft')}
                    >
                        <Clock size={16} />
                        <span>Drafts</span>
                        <span className="tab-count-pill">{draftExams.length}</span>
                    </button>
                </div>
            </div>}

            {error && (
                <div className="md-alert md-alert-error" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <AlertCircle size={18} />
                        <span>{error}</span>
                    </div>
                    {!teacher && (
                        <div style={{ display: 'flex', gap: 8 }}>
                            <button
                                type="button"
                                className="md-btn md-btn-sm md-btn-primary"
                                onClick={() => demoLogin().then(fetchExams)}
                                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                            >
                                <Sparkles size={14} />
                                <span>Quick Demo Login</span>
                            </button>
                            <button
                                type="button"
                                className="md-btn md-btn-sm md-btn-outlined"
                                onClick={() => setShowAuthModal(true)}
                                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                            >
                                <Lock size={14} />
                                <span>Sign In</span>
                            </button>
                        </div>
                    )}
                </div>
            )}

            {loading ? (
                <div className="md-loading">Loading exams...</div>
            ) : displayedExams.length === 0 ? (
                <div className="md-empty-card">
                    <FileText size={48} className="md-empty-icon" />
                    <h3>{historyOnly ? 'No Exam History Yet' : activeTab === 'active' ? 'No Active Exams' : 'No Draft Exams'}</h3>
                    <p>
                        {historyOnly ? 'Completed exams and their summaries will appear here.' : activeTab === 'active'
                            ? 'Click "Create Exam" above to set up your first exam code and question paper.'
                            : 'Draft exams will appear here until they are activated.'}
                    </p>
                    {!historyOnly && activeTab === 'active' && (
                        <button className="md-btn md-btn-primary" onClick={() => setShowModal(true)} style={{ marginTop: '16px' }}>
                            <Plus size={18} />
                            <span>Create First Exam</span>
                        </button>
                    )}
                </div>
            ) : (
                <div className="exam-card-grid">
                    {displayedExams.map((exam) => {
                        const isLive = exam.status === 'active';
                        const isCompleted = exam.status === 'completed';

                        return (
                            <div
                                key={exam._id}
                                className={`md-card exam-card ${isCompleted ? 'completed-card' : ''}`}
                            >
                                {/* Row 1: Exam Code + Status + Delete */}
                                <div className="exam-card-top" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                        <div className="exam-code-badge" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>{exam.examCode}</div>
                                        <span className={`md-badge ${isLive ? 'status-active live-pulse' : isCompleted ? 'status-completed' : 'status-draft'}`} style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                                            {isLive && <span className="live-dot" />}
                                            {isLive && <span>LIVE</span>}
                                            {isCompleted && <CheckCircle size={12} />}
                                            {isCompleted && <span>COMPLETED</span>}
                                            {exam.status === 'draft' && <Clock size={12} />}
                                            {exam.status === 'draft' && <span>DRAFT</span>}
                                            {exam.status === 'scheduled' && <Clock size={12} />}
                                            {exam.status === 'scheduled' && <span>SCHEDULED</span>}
                                        </span>
                                    </div>
                                    <button
                                        className="md-icon-btn btn-delete-icon"
                                        onClick={() => setDeleteExamModalData({ id: exam._id, title: exam.title, code: exam.examCode })}
                                        title="Delete Exam"
                                        style={{ color: 'var(--danger)', flexShrink: 0 }}
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </div>

                                {/* Title */}
                                <h3 className="exam-card-title" style={{ margin: '0 0 8px 0', fontSize: '17px', fontWeight: 700, lineHeight: 1.3 }}>{exam.title}</h3>

                                {/* Row 2: Compact Mode / State / Roster Chips */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
                                    <span className="md-badge" style={{
                                        background: exam.examType === 'physical_lab' ? 'var(--primary-soft)' : 'var(--bg-muted)',
                                        color: exam.examType === 'physical_lab' ? 'var(--primary)' : 'var(--text-muted)',
                                        fontWeight: 600,
                                        fontSize: '11px',
                                        padding: '3px 8px',
                                        whiteSpace: 'nowrap'
                                    }}>
                                        {exam.examType === 'physical_lab' ? <><Building2 size={11} /><span>Physical Lab</span></> : <><Globe size={11} /><span>Remote Online</span></>}
                                    </span>
                                    {isLive && exam.paperPath && !exam.paperReleased && (
                                        <span className="md-badge" style={{ background: 'var(--warning-soft)', color: 'var(--warning)', fontWeight: 600, fontSize: '11px', padding: '3px 8px', whiteSpace: 'nowrap' }}>
                                            <Lock size={11} />
                                            <span>Waiting Lobby</span>
                                        </span>
                                    )}
                                    {isLive && exam.paperPath && exam.paperReleased && (
                                        <span className="md-badge" style={{ background: 'var(--success-soft)', color: 'var(--success)', fontWeight: 600, fontSize: '11px', padding: '3px 8px', whiteSpace: 'nowrap' }}>
                                            <Unlock size={11} />
                                            <span>Paper Live</span>
                                        </span>
                                    )}
                                    {exam.restrictToAllowedStudents && (
                                        <span className="md-badge" style={{ background: 'var(--bg-muted)', color: 'var(--text-main)', fontWeight: 600, fontSize: '11px', padding: '3px 8px', whiteSpace: 'nowrap' }}>
                                            <Users size={11} />
                                            <span>Roster ({(exam.allowedRollNumbers || []).length})</span>
                                        </span>
                                    )}
                                    {exam.status === 'scheduled' && exam.scheduledStartAt && (
                                        <span className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', fontWeight: 600, fontSize: '11px', padding: '3px 8px', whiteSpace: 'nowrap' }}>
                                            Starts {new Date(exam.scheduledStartAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    )}
                                    {!exam.isMine && exam.createdByName && (
                                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                            By {exam.createdByName}
                                        </span>
                                    )}
                                </div>

                                <div className="exam-card-meta">
                                    <div className="meta-item" style={{ minWidth: 0 }}>
                                        <FileText size={14} style={{ flexShrink: 0 }} />
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={exam.paperFilename || 'No paper attached'}>
                                            {exam.paperFilename || 'No paper attached'}
                                        </span>
                                    </div>
                                    <div className="meta-item">
                                        <Users size={14} style={{ flexShrink: 0 }} />
                                        <span>{isLive ? (exam.activeStudents || 0) : (exam.totalStudents ?? exam.activeStudents ?? 0)} Candidates {isLive ? 'Live' : 'Participated'}</span>
                                    </div>
                                    <div className="meta-item">
                                        <Clock size={14} style={{ flexShrink: 0 }} />
                                        <span>{exam.durationMinutes ? `${exam.durationMinutes} Mins` : 'Untimed'} &bull; {new Date(exam.createdAt).toLocaleDateString()}</span>
                                    </div>
                                    {exam.rules && (
                                        <div className="meta-item" style={{ fontSize: '11px', color: 'var(--text-muted)', flexWrap: 'wrap', gap: '5px', marginTop: '4px' }}>
                                            {exam.rules.detectCellPhone && <span className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', padding: '2px 7px', whiteSpace: 'nowrap' }}><Smartphone size={11} /><span>Mobile</span></span>}
                                            {exam.rules.detectMultiplePersons && <span className="md-badge" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', padding: '2px 7px', whiteSpace: 'nowrap' }}><Users size={11} /><span>Multi-Person</span></span>}
                                            {exam.rules.enforceAppWhitelist && <span className="md-badge" style={{ background: 'var(--success-soft)', color: 'var(--success)', padding: '2px 7px', whiteSpace: 'nowrap' }}><Monitor size={11} /><span>Whitelist</span></span>}
                                            {exam.rules.autoTerminateRiskScore > 0 && <span className="md-badge" style={{ background: 'var(--warning-soft)', color: 'var(--warning)', padding: '2px 7px', whiteSpace: 'nowrap' }}><AlertTriangle size={11} /><span>Alert Threshold ({exam.rules.autoTerminateRiskScore})</span></span>}
                                        </div>
                                    )}

                                    {exam.rules?.permittedFiles?.length > 0 && (
                                        <details style={{ fontSize: '12px', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>
                                            <summary>{exam.rules.permittedFiles.length} approved existing files</summary>
                                            <ul>{exam.rules.permittedFiles.map(file => <li key={file}>{file}</li>)}</ul>
                                        </details>
                                    )}
                                    {exam.allowedApplications && exam.allowedApplications.length > 0 ? (
                                        <div className="meta-item" style={{ fontSize: '11px', color: 'var(--primary)', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                                            <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>Allowed Tools:</span>
                                            {exam.allowedApplications.map(app => (
                                                <span key={app.executable} className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', padding: '2px 7px', whiteSpace: 'nowrap' }}>
                                                    {app.name || app.executable}
                                                </span>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="meta-item" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                                            <span className="md-badge" style={{ background: 'var(--bg-muted)', color: 'var(--text-muted)', padding: '2px 7px', whiteSpace: 'nowrap' }}>
                                                <Lock size={11} />
                                                <span>Strict Lockdown (0 External Apps)</span>
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <div className="exam-card-actions" style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: 'auto', paddingTop: '12px', borderTop: '1px solid var(--border-color)' }}>
                                    {(exam.status === 'draft' || exam.status === 'scheduled') && (
                                        <button
                                            className="md-btn md-btn-primary md-btn-sm"
                                            style={{ width: '100%', justifyContent: 'center', whiteSpace: 'nowrap' }}
                                            onClick={() => handleUpdateStatus(exam._id, 'active')}
                                        >
                                            <Play size={14} />
                                            <span>{exam.status === 'scheduled' ? 'Start Exam Early' : 'Activate Exam'}</span>
                                        </button>
                                    )}

                                    {isLive && (
                                        <>
                                            {exam.paperPath && !exam.paperReleased && (
                                                <button
                                                    className="md-btn md-btn-primary md-btn-sm"
                                                    style={{
                                                        width: '100%',
                                                        justifyContent: 'center',
                                                        whiteSpace: 'nowrap',
                                                        fontWeight: 600
                                                    }}
                                                    disabled={releasingMap[exam.examCode || exam._id]}
                                                    onClick={() => handleReleasePaper(exam.examCode || exam._id)}
                                                >
                                                    <Send size={14} />
                                                    <span>{releasingMap[exam.examCode || exam._id] ? 'Releasing...' : 'Release Paper & Start Exam'}</span>
                                                </button>
                                            )}
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', width: '100%' }}>
                                                <button
                                                    className="md-btn md-btn-outlined md-btn-sm btn-end-exam"
                                                    style={{ justifyContent: 'center', whiteSpace: 'nowrap' }}
                                                    onClick={() => setEndExamModalData({ id: exam._id, title: exam.title })}
                                                >
                                                    <CheckCircle size={14} />
                                                    <span>End Exam</span>
                                                </button>
                                                <button
                                                    className={`md-btn ${exam.paperPath && !exam.paperReleased ? 'md-btn-outlined' : 'md-btn-primary'} md-btn-sm`}
                                                    style={{ justifyContent: 'center', whiteSpace: 'nowrap' }}
                                                    onClick={() => onSelectExamForMonitoring && onSelectExamForMonitoring(exam)}
                                                >
                                                    <Eye size={14} />
                                                    <span>Live Monitor</span>
                                                </button>
                                            </div>
                                        </>
                                    )}

                                    {isCompleted && (
                                        <button
                                            className="md-btn md-btn-primary md-btn-sm"
                                            onClick={() => onSelectExamSummary && onSelectExamSummary(exam._id)}
                                            style={{ width: '100%', justifyContent: 'center', whiteSpace: 'nowrap' }}
                                        >
                                            <BarChart2 size={14} />
                                            <span>View Summary & Analytics</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* End Exam Confirmation Dialog Modal */}
            {endExamModalData && (
                <ModalPortal>
                    <div className="md-modal-overlay" onClick={() => setEndExamModalData(null)}>
                        <div className="md-modal-card" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
                            <div className="md-modal-header" style={{ borderBottom: 'none', paddingBottom: '0' }}>
                                <h3 style={{ color: 'var(--risk-high)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <AlertCircle size={20} /> End Exam Session?
                                </h3>
                                <button className="md-icon-btn" onClick={() => setEndExamModalData(null)}>
                                    <X size={20} />
                                </button>
                            </div>
                            <div style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.5' }}>
                                Are you sure you want to end <strong>"{endExamModalData.title}"</strong>?
                                <p style={{ marginTop: '8px', color: 'var(--text-primary)', fontWeight: '500' }}>
                                    Students will no longer be able to join or submit answers. All active candidate sessions will be finalized into historical archives.
                                </p>
                            </div>
                            <div className="md-modal-actions" style={{ paddingTop: '8px' }}>
                                <button className="md-btn md-btn-text" onClick={() => setEndExamModalData(null)}>
                                    Cancel
                                </button>
                                <button
                                    className="md-btn md-btn-danger"
                                    onClick={() => handleUpdateStatus(endExamModalData.id, 'completed')}
                                >
                                    Confirm End Exam
                                </button>
                            </div>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* Delete Exam Confirmation Dialog Modal */}
            {deleteExamModalData && (
                <ModalPortal>
                    <div className="md-modal-overlay" onClick={() => setDeleteExamModalData(null)}>
                        <div className="md-modal-card" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
                            <div className="md-modal-header" style={{ borderBottom: 'none', paddingBottom: '0' }}>
                                <h3 style={{ color: 'var(--risk-high)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <Trash2 size={20} /> Delete Exam?
                                </h3>
                                <button className="md-icon-btn" onClick={() => setDeleteExamModalData(null)}>
                                    <X size={20} />
                                </button>
                            </div>
                            <div style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.5' }}>
                                Are you sure you want to delete <strong>"{deleteExamModalData.title}"</strong> ({deleteExamModalData.code})?
                                <p style={{ marginTop: '8px', color: 'var(--risk-high)', fontWeight: '500' }}>
                                    This will permanently delete this exam and clean up its question paper. This action cannot be undone.
                                </p>
                            </div>
                            <div className="md-modal-actions" style={{ paddingTop: '8px' }}>
                                <button className="md-btn md-btn-text" onClick={() => setDeleteExamModalData(null)}>
                                    Cancel
                                </button>
                                <button
                                    className="md-btn md-btn-danger"
                                    onClick={() => handleDeleteExam(deleteExamModalData.id)}
                                >
                                    Confirm Delete
                                </button>
                            </div>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* Create Exam Modal */}
            {showModal && (
                <ModalPortal>
                    <div className="md-modal-overlay" onClick={() => !submitting && setShowModal(false)}>
                        <div
                            className="md-modal-card"
                            style={{
                                maxWidth: '820px',
                                width: '94vw',
                                maxHeight: '90vh',
                                display: 'flex',
                                flexDirection: 'column',
                                padding: 0,
                                overflow: 'hidden'
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="md-modal-header" style={{ padding: '20px 24px 16px', marginBottom: 0, borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
                                <div>
                                    <h3 style={{ margin: 0 }}>Create New Exam</h3>
                                    <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                                        Configure exam details, proctoring mode, and optional permitted tools.
                                    </p>
                                </div>
                                <button className="md-icon-btn" onClick={() => setShowModal(false)} aria-label="Close">
                                    <X size={20} />
                                </button>
                            </div>

                            <form onSubmit={handleCreateExam} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                                <div style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                                    {formError && (
                                        <div className="md-alert md-alert-error" style={{ margin: 0 }}>
                                            <AlertCircle size={16} />
                                            <span>{formError}</span>
                                        </div>
                                    )}

                                    {/* Section 1: Exam Basics */}
                                    <div style={{
                                        background: 'var(--bg-subtle)',
                                        border: '1px solid var(--border-subtle)',
                                        borderRadius: '12px',
                                        padding: '16px 18px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '14px'
                                    }}>
                                        <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                                            1. Exam Details
                                        </div>

                                        <div className="md-form-group" style={{ marginBottom: 0 }}>
                                            <label>Exam Title *</label>
                                            <input
                                                type="text"
                                                className="md-input"
                                                placeholder="e.g. Computer Science CS101 Midterm Exam"
                                                value={title}
                                                onChange={(e) => setTitle(e.target.value)}
                                                required
                                            />
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '12px' }}>
                                            <div className="md-form-group" style={{ marginBottom: 0 }}>
                                                <label>Exam Code (Optional)</label>
                                                <input
                                                    type="text"
                                                    className="md-input"
                                                    placeholder="Auto-generated if empty"
                                                    value={customCode}
                                                    onChange={(e) => setCustomCode(e.target.value)}
                                                />
                                            </div>

                                            <div className="md-form-group" style={{ marginBottom: 0 }}>
                                                <label>Duration</label>
                                                <select
                                                    className="md-select"
                                                    value={durationMinutes}
                                                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                                                >
                                                    <option value={30}>30 Minutes</option>
                                                    <option value={60}>60 Minutes (1 Hour)</option>
                                                    <option value={90}>90 Minutes (1.5 Hours)</option>
                                                    <option value={120}>120 Minutes (2 Hours)</option>
                                                </select>
                                            </div>

                                            <div className="md-form-group" style={{ marginBottom: 0 }}>
                                                <label>Initial Status</label>
                                                <select
                                                    className="md-select"
                                                    value={status}
                                                    onChange={(e) => setStatus(e.target.value)}
                                                >
                                                    <option value="active">Active (Ready Now)</option>
                                                    <option value="scheduled">Scheduled (Auto-Start Later)</option>
                                                    <option value="draft">Draft (Save for Later)</option>
                                                </select>
                                            </div>
                                        </div>

                                        {status === 'scheduled' && (
                                            <div className="md-form-group" style={{ marginTop: '12px', marginBottom: 0 }}>
                                                <label>Scheduled Start Date &amp; Time *</label>
                                                <input
                                                    type="datetime-local"
                                                    className="md-input"
                                                    value={scheduledStartAt}
                                                    onChange={(e) => setScheduledStartAt(e.target.value)}
                                                    required
                                                />
                                                {scheduledStartAt && !Number.isNaN(new Date(scheduledStartAt).getTime()) && (
                                                    <div style={{ fontSize: '11.5px', color: 'var(--primary)', marginTop: '5px', fontWeight: 500 }}>
                                                        Auto-starts {new Date(scheduledStartAt).toLocaleString()} · Auto-ends {new Date(new Date(scheduledStartAt).getTime() + (Number(durationMinutes) || 60) * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        <div className="md-form-group" style={{ marginBottom: 0 }}>
                                            <label>Question Paper (PDF / DOCX, Optional)</label>
                                            <input
                                                type="file"
                                                className="md-file-input"
                                                accept=".pdf,.docx,.doc"
                                                onChange={(e) => setPaperFile(e.target.files[0] || null)}
                                            />
                                        </div>

                                        <div className="md-form-group" style={{ marginBottom: 0 }}>
                                            <label>Candidate Access</label>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setRestrictToAllowedStudents(false)}
                                                    style={{
                                                        padding: '9px 12px',
                                                        borderRadius: '8px',
                                                        fontSize: '12.5px',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        textAlign: 'left',
                                                        border: !restrictToAllowedStudents ? '1.5px solid var(--primary)' : '1px solid var(--border-subtle)',
                                                        background: !restrictToAllowedStudents ? 'var(--primary-soft)' : 'var(--bg-card)',
                                                        color: !restrictToAllowedStudents ? 'var(--primary)' : 'var(--text-main)'
                                                    }}
                                                >
                                                    Everyone with Exam Code
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setRestrictToAllowedStudents(true)}
                                                    style={{
                                                        padding: '9px 12px',
                                                        borderRadius: '8px',
                                                        fontSize: '12.5px',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        textAlign: 'left',
                                                        border: restrictToAllowedStudents ? '1.5px solid var(--primary)' : '1px solid var(--border-subtle)',
                                                        background: restrictToAllowedStudents ? 'var(--primary-soft)' : 'var(--bg-card)',
                                                        color: restrictToAllowedStudents ? 'var(--primary)' : 'var(--text-main)'
                                                    }}
                                                >
                                                    Allowed Roll Numbers Only
                                                </button>
                                            </div>

                                            {restrictToAllowedStudents && (
                                                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                                                        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                                            Paste roll numbers (one per line or comma-separated) · <strong>{parseRollNumbers(allowedRollNumbersText).length}</strong> loaded
                                                        </span>
                                                        <label className="md-btn md-btn-outlined md-btn-sm" style={{ cursor: 'pointer', fontSize: '11.5px', padding: '4px 10px' }}>
                                                            Import CSV / TXT
                                                            <input type="file" accept=".csv,.txt" onChange={handleRosterCsvImport} style={{ display: 'none' }} />
                                                        </label>
                                                    </div>
                                                    <textarea
                                                        className="md-input"
                                                        rows={3}
                                                        placeholder={"233163\n233164\nFA22-BCS-042"}
                                                        value={allowedRollNumbersText}
                                                        onChange={(e) => setAllowedRollNumbersText(e.target.value)}
                                                        style={{ fontFamily: 'monospace', fontSize: '12.5px', resize: 'vertical' }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Section 2: Environment & Proctoring */}
                                    <div style={{
                                        background: 'var(--bg-subtle)',
                                        border: '1px solid var(--border-subtle)',
                                        borderRadius: '12px',
                                        padding: '16px 18px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '14px'
                                    }}>
                                        <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                                            2. Proctoring Mode &amp; AI Rules
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                            <div
                                                onClick={() => setExamType('online')}
                                                style={{
                                                    border: examType === 'online' ? '1.5px solid var(--primary)' : '1px solid var(--border-subtle)',
                                                    background: examType === 'online' ? 'var(--primary-soft)' : 'var(--bg-card)',
                                                    borderRadius: '10px',
                                                    padding: '12px 14px',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                <div style={{ fontWeight: 600, fontSize: '13.5px', color: examType === 'online' ? 'var(--primary)' : 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                                    <Globe size={15} />
                                                    <span>Remote Online Exam</span>
                                                </div>
                                                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.4 }}>
                                                    Webcam AI, Kiosk Lockdown &amp; Optional Side Camera. Ideal for remote exams.
                                                </div>
                                            </div>

                                            <div
                                                onClick={() => setExamType('physical_lab')}
                                                style={{
                                                    border: examType === 'physical_lab' ? '1.5px solid var(--primary)' : '1px solid var(--border-subtle)',
                                                    background: examType === 'physical_lab' ? 'var(--primary-soft)' : 'var(--bg-card)',
                                                    borderRadius: '10px',
                                                    padding: '12px 14px',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                <div style={{ fontWeight: 600, fontSize: '13.5px', color: examType === 'physical_lab' ? 'var(--primary)' : 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                                    <Building2 size={15} />
                                                    <span>On-Campus Lab Exam</span>
                                                </div>
                                                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.4 }}>
                                                    No Webcam Needed. USB Guard, Clipboard Block &amp; Process Lockdown.
                                                </div>
                                            </div>
                                        </div>

                                        {examType === 'online' && (
                                            <label style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: '12px',
                                                padding: '11px 14px',
                                                borderRadius: '10px',
                                                border: requireSecondaryCamera ? '1.5px solid var(--primary)' : '1px solid var(--border-subtle)',
                                                background: requireSecondaryCamera ? 'var(--primary-soft)' : 'var(--bg-card)',
                                                cursor: 'pointer'
                                            }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <Smartphone size={16} style={{ color: requireSecondaryCamera ? 'var(--primary)' : 'var(--text-muted)', flexShrink: 0 }} />
                                                    <div>
                                                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
                                                            Require Secondary Phone Side-Camera
                                                        </div>
                                                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                                                            QR-paired desk camera with on-device AI · snapshots on alerts only (no live stream)
                                                        </div>
                                                    </div>
                                                </div>
                                                <input
                                                    type="checkbox"
                                                    checked={requireSecondaryCamera}
                                                    onChange={(e) => setRequireSecondaryCamera(e.target.checked)}
                                                    style={{ accentColor: 'var(--primary)', width: '16px', height: '16px', cursor: 'pointer' }}
                                                />
                                            </label>
                                        )}

                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px', paddingTop: '4px' }}>
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                                <input type="checkbox" checked={detectCellPhone} onChange={(e) => setDetectCellPhone(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
                                                <Smartphone size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                                <span>Mobile Phone AI Detection</span>
                                            </label>

                                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                                <input type="checkbox" checked={detectMultiplePersons} onChange={(e) => setDetectMultiplePersons(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
                                                <Users size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                                <span>Multiple Persons Detection</span>
                                            </label>

                                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                                <input type="checkbox" checked={enforceAppWhitelist} onChange={(e) => setEnforceAppWhitelist(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
                                                <Monitor size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                                <span>App Whitelist Enforcement</span>
                                            </label>

                                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                                <input type="checkbox" checked={detectLookingAway} onChange={(e) => setDetectLookingAway(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
                                                <Eye size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                                <span>Gaze / Looking Away Alerts</span>
                                            </label>
                                        </div>

                                        <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)', display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '12px', alignItems: 'center' }}>
                                            <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', margin: 0 }}>
                                                <AlertTriangle size={14} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                                                <span>High-Risk Review Threshold</span>
                                            </label>
                                            <select
                                                className="md-select"
                                                value={autoTerminateRiskScore}
                                                onChange={(e) => setAutoTerminateRiskScore(Number(e.target.value))}
                                                style={{ fontSize: '12.5px', padding: '7px 10px' }}
                                            >
                                                <option value={60}>High Sensitivity (Risk &ge; 60)</option>
                                                <option value={75}>Standard Sensitivity (Risk &ge; 75 · Default)</option>
                                                <option value={90}>Low Sensitivity (Risk &ge; 90)</option>
                                                <option value={0}>Standard Alerts Only</option>
                                            </select>
                                        </div>
                                    </div>

                                    {/* Section 3: Collapsible Permitted Software & Files */}
                                    <details
                                        style={{
                                            background: 'var(--bg-subtle)',
                                            border: '1px solid var(--border-subtle)',
                                            borderRadius: '12px',
                                            padding: '14px 18px'
                                        }}
                                    >
                                        <summary style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            cursor: 'pointer',
                                            listStyle: 'none',
                                            userSelect: 'none'
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '13.5px', color: 'var(--text-main)' }}>
                                                <Monitor size={15} style={{ color: 'var(--primary)' }} />
                                                <span>3. Permitted Software &amp; Approved Files (Optional)</span>
                                            </div>
                                            <span style={{
                                                fontSize: '11.5px',
                                                fontWeight: 600,
                                                padding: '3px 9px',
                                                borderRadius: '999px',
                                                background: allowedApps.length > 0 ? 'var(--success-soft)' : 'var(--bg-card)',
                                                color: allowedApps.length > 0 ? 'var(--success-text)' : 'var(--text-muted)',
                                                border: '1px solid var(--border-subtle)'
                                            }}>
                                                {allowedApps.length > 0 ? `${allowedApps.length} Tools Permitted` : 'Full Lockdown (Click to Configure)'}
                                            </span>
                                        </summary>

                                        <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
                                                Leave empty for strict Kiosk Lockdown, or pick tools students are allowed to open during this exam.
                                            </p>

                                            {/* Preset Tiles */}
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '8px' }}>
                                                {SOFTWARE_PRESETS.map((preset) => {
                                                    const isSelected = allowedApps.some(a => a.executable.toLowerCase() === preset.executable.toLowerCase());
                                                    const PresetIcon = preset.Icon;
                                                    return (
                                                        <div
                                                            key={preset.id}
                                                            onClick={() => togglePresetApp(preset)}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '8px',
                                                                padding: '8px 10px',
                                                                borderRadius: '8px',
                                                                border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--border-subtle)',
                                                                background: isSelected ? 'var(--primary-soft)' : 'var(--bg-card)',
                                                                cursor: 'pointer',
                                                                userSelect: 'none',
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            <PresetIcon size={15} style={{ color: isSelected ? 'var(--primary)' : 'var(--text-muted)', flexShrink: 0 }} />
                                                            <div style={{ flex: 1, overflow: 'hidden' }}>
                                                                <div style={{ fontSize: '12px', fontWeight: isSelected ? 600 : 500, color: isSelected ? 'var(--primary)' : 'var(--text-main)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                                                                    {preset.name}
                                                                </div>
                                                                <div style={{ fontSize: '10px', color: isSelected ? 'var(--primary)' : 'var(--text-muted)' }}>
                                                                    {preset.executable}
                                                                </div>
                                                            </div>
                                                            <input
                                                                type="checkbox"
                                                                checked={isSelected}
                                                                onChange={() => { }}
                                                                style={{ cursor: 'pointer', accentColor: 'var(--primary)' }}
                                                            />
                                                        </div>
                                                    );
                                                })}
                                            </div>

                                            {/* Custom Executable Adder */}
                                            <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                                                <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-main)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                    <Plus size={13} />
                                                    <span>Add Custom Application</span>
                                                </div>
                                                <div style={{ display: 'flex', gap: '8px' }}>
                                                    <input
                                                        type="text"
                                                        className="md-input"
                                                        placeholder="Software Name (e.g. Packet Tracer)"
                                                        value={customAppName}
                                                        onChange={(e) => setCustomAppName(e.target.value)}
                                                        style={{ fontSize: '12px', padding: '7px 10px' }}
                                                    />
                                                    <input
                                                        type="text"
                                                        className="md-input"
                                                        placeholder="Executable (e.g. packettracer.exe)"
                                                        value={customAppExe}
                                                        onChange={(e) => setCustomAppExe(e.target.value)}
                                                        style={{ fontSize: '12px', padding: '7px 10px' }}
                                                    />
                                                    <button
                                                        type="button"
                                                        className="md-btn md-btn-outlined md-btn-sm"
                                                        onClick={handleAddCustomApp}
                                                        style={{ whiteSpace: 'nowrap' }}
                                                    >
                                                        Add Tool
                                                    </button>
                                                </div>

                                                {allowedApps.filter(a => !SOFTWARE_PRESETS.some(p => p.executable.toLowerCase() === a.executable.toLowerCase())).length > 0 && (
                                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                                                        {allowedApps
                                                            .filter(a => !SOFTWARE_PRESETS.some(p => p.executable.toLowerCase() === a.executable.toLowerCase()))
                                                            .map(app => (
                                                                <span
                                                                    key={app.executable}
                                                                    className="md-badge"
                                                                    style={{ background: 'var(--primary-soft)', color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 8px' }}
                                                                >
                                                                    <span>{app.name} ({app.executable})</span>
                                                                    <X
                                                                        size={12}
                                                                        style={{ cursor: 'pointer' }}
                                                                        onClick={() => handleRemoveAllowedApp(app.executable)}
                                                                    />
                                                                </span>
                                                            ))}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Approved Existing Files */}
                                            <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                                                <label htmlFor="permitted-files" style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-main)', display: 'block', marginBottom: '6px' }}>
                                                    Approved Existing Files (optional · one candidate-PC path per line)
                                                </label>
                                                <textarea
                                                    id="permitted-files"
                                                    className="md-input"
                                                    rows={2}
                                                    value={permittedFiles}
                                                    onChange={(event) => setPermittedFiles(event.target.value)}
                                                    placeholder={'C:\\ExamMaterials\\template.docx'}
                                                    style={{ width: '100%', fontSize: '12px' }}
                                                />
                                            </div>
                                        </div>
                                    </details>
                                </div>

                                {/* Sticky Footer Actions */}
                                <div className="md-modal-actions" style={{ padding: '14px 24px', marginTop: 0, borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-card)', flexShrink: 0 }}>
                                    <button type="button" className="md-btn md-btn-text" onClick={() => setShowModal(false)}>
                                        Cancel
                                    </button>
                                    <button type="submit" className="md-btn md-btn-primary" disabled={submitting}>
                                        {submitting ? 'Creating...' : 'Create Exam'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}
        </div>
    );
}
