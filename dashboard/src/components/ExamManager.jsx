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
    const [formError, setFormError] = useState(null);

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
        if (!title.trim()) {
            setFormError('Exam title is required.');
            return;
        }

        setSubmitting(true);
        setFormError(null);

        try {
            const formData = new FormData();
            formData.append('title', title.trim());
            if (customCode.trim()) {
                formData.append('examCode', customCode.trim().toUpperCase());
            }
            formData.append('status', status);
            formData.append('examType', examType);
            formData.append('requireSecondaryCamera', String(requireSecondaryCamera));
            formData.append('durationMinutes', durationMinutes);
            formData.append('rules', JSON.stringify({
                detectCellPhone: examType === 'physical_lab' ? false : detectCellPhone,
                detectMultiplePersons: examType === 'physical_lab' ? false : detectMultiplePersons,
                enforceAppWhitelist,
                permittedFiles: permittedFiles.split(/\r?\n/).map(file => file.trim()).filter(Boolean),
                detectLookingAway: examType === 'physical_lab' ? false : detectLookingAway,
                autoTerminateRiskScore: Number(autoTerminateRiskScore)
            }));

            if (paperFile) {
                formData.append('paper', paperFile);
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
            setExamType('online');
            setRequireSecondaryCamera(false);
            setPaperFile(null);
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
    const draftExams = exams.filter(e => e.status === 'draft');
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
                                <div className="exam-card-top">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <div className="exam-code-badge">{exam.examCode}</div>
                                        <span className="md-badge" style={{
                                            background: exam.examType === 'physical_lab' ? 'var(--primary-soft)' : 'var(--bg-muted)',
                                            color: exam.examType === 'physical_lab' ? 'var(--primary)' : 'var(--text-muted)',
                                            fontWeight: 600,
                                            fontSize: '11px',
                                            padding: '2px 8px'
                                        }}>
                                            {exam.examType === 'physical_lab' ? <><Building2 size={11} /><span>Physical Lab</span></> : <><Globe size={11} /><span>Remote Online</span></>}
                                        </span>
                                        {exam.isMine ? (
                                            <span className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', fontWeight: 600, fontSize: '11px', padding: '2px 8px' }}>
                                                Created by You
                                            </span>
                                        ) : exam.createdByName ? (
                                            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                By: {exam.createdByName}
                                            </span>
                                        ) : null}
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <span className={`md-badge ${isLive ? 'status-active live-pulse' : isCompleted ? 'status-completed' : 'status-draft'}`}>
                                            {isLive && <span className="live-dot" />}
                                            {isLive && <span>LIVE</span>}
                                            {isCompleted && <CheckCircle size={12} />}
                                            {isCompleted && <span>COMPLETED</span>}
                                            {exam.status === 'draft' && <Clock size={12} />}
                                            {exam.status === 'draft' && <span>DRAFT</span>}
                                        </span>
                                        {isLive && exam.paperPath && !exam.paperReleased && (
                                            <span className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', fontWeight: 600, fontSize: '11px', padding: '2px 8px' }}>
                                                <Lock size={11} />
                                                <span>Lobby</span>
                                            </span>
                                        )}
                                        {isLive && exam.paperPath && exam.paperReleased && (
                                            <span className="md-badge" style={{ background: 'var(--success-soft)', color: 'var(--success)', fontWeight: 600, fontSize: '11px', padding: '2px 8px' }}>
                                                <Unlock size={11} />
                                                <span>Unlocked</span>
                                            </span>
                                        )}
                                        <button
                                            className="md-icon-btn btn-delete-icon"
                                            onClick={() => setDeleteExamModalData({ id: exam._id, title: exam.title, code: exam.examCode })}
                                            title="Delete Exam"
                                            style={{ color: 'var(--danger)' }}
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </div>

                                <h3 className="exam-card-title">{exam.title}</h3>

                                <div className="exam-card-meta">
                                    <div className="meta-item">
                                        <FileText size={15} />
                                        <span>{exam.paperFilename || 'No paper attached'}</span>
                                    </div>
                                    <div className="meta-item">
                                        <Users size={15} />
                                        <span>{isLive ? (exam.activeStudents || 0) : (exam.totalStudents ?? exam.activeStudents ?? 0)} Candidates {isLive ? 'Live' : 'Participated'}</span>
                                    </div>
                                    <div className="meta-item">
                                        <Clock size={15} />
                                        <span>{exam.durationMinutes ? `${exam.durationMinutes} Mins` : 'Untimed'} &bull; {new Date(exam.createdAt).toLocaleDateString()}</span>
                                    </div>
                                    {exam.rules && (
                                        <div className="meta-item" style={{ fontSize: '11px', color: 'var(--text-muted)', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                                            {exam.rules.detectCellPhone && <span className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', padding: '2px 7px' }}><Smartphone size={11} /><span>Mobile</span></span>}
                                            {exam.rules.detectMultiplePersons && <span className="md-badge" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', padding: '2px 7px' }}><Users size={11} /><span>Multi-Person</span></span>}
                                            {exam.rules.enforceAppWhitelist && <span className="md-badge" style={{ background: 'var(--success-soft)', color: 'var(--success)', padding: '2px 7px' }}><Monitor size={11} /><span>Whitelist</span></span>}
                                            {exam.rules.autoTerminateRiskScore > 0 && <span className="md-badge" style={{ background: 'var(--warning-soft)', color: 'var(--warning)', padding: '2px 7px' }}><AlertTriangle size={11} /><span>Alert Threshold ({exam.rules.autoTerminateRiskScore})</span></span>}
                                        </div>
                                    )}

                                    {exam.rules?.permittedFiles?.length > 0 && (
                                        <details style={{ fontSize: '12px', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>
                                            <summary>{exam.rules.permittedFiles.length} approved existing files</summary>
                                            <ul>{exam.rules.permittedFiles.map(file => <li key={file}>{file}</li>)}</ul>
                                        </details>
                                    )}
                                    {exam.allowedApplications && exam.allowedApplications.length > 0 ? (
                                        <div className="meta-item" style={{ fontSize: '11px', color: 'var(--primary)', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                                            <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>Allowed Tools:</span>
                                            {exam.allowedApplications.map(app => (
                                                <span key={app.executable} className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', padding: '1px 6px' }}>
                                                    {app.name || app.executable}
                                                </span>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="meta-item" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                                            <span className="md-badge" style={{ background: 'var(--bg-muted)', color: 'var(--text-muted)', padding: '2px 7px' }}>
                                                <Lock size={11} />
                                                <span>Strict Lockdown (0 External Apps)</span>
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <div className="exam-card-actions">
                                    {exam.status === 'draft' && (
                                        <button
                                            className="md-btn md-btn-outlined md-btn-sm"
                                            onClick={() => handleUpdateStatus(exam._id, 'active')}
                                        >
                                            <Play size={14} />
                                            <span>Activate</span>
                                        </button>
                                    )}

                                    {isLive && (
                                        <>
                                            {exam.paperPath && !exam.paperReleased && (
                                                <button
                                                    className="md-btn md-btn-sm"
                                                    style={{
                                                        background: 'var(--primary-bg)',
                                                        color: 'var(--text-on-color)',
                                                        fontWeight: 600,
                                                        border: 'none',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '6px'
                                                    }}
                                                    disabled={releasingMap[exam.examCode || exam._id]}
                                                    onClick={() => handleReleasePaper(exam.examCode || exam._id)}
                                                >
                                                    <Send size={14} />
                                                    <span>{releasingMap[exam.examCode || exam._id] ? 'Releasing...' : 'Release Paper & Start Exam'}</span>
                                                </button>
                                            )}
                                            <button
                                                className="md-btn md-btn-outlined md-btn-sm btn-end-exam"
                                                onClick={() => setEndExamModalData({ id: exam._id, title: exam.title })}
                                            >
                                                <CheckCircle size={14} />
                                                <span>End Exam</span>
                                            </button>
                                            <button
                                                className="md-btn md-btn-primary md-btn-sm"
                                                onClick={() => onSelectExamForMonitoring && onSelectExamForMonitoring(exam)}
                                            >
                                                <Eye size={14} />
                                                <span>Live Monitor</span>
                                            </button>
                                        </>
                                    )}

                                    {isCompleted && (
                                        <button
                                            className="md-btn md-btn-primary md-btn-sm"
                                            onClick={() => onSelectExamSummary && onSelectExamSummary(exam._id)}
                                            style={{ width: '100%' }}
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
                    <div className="md-modal-card" style={{ maxWidth: '720px', width: '94vw' }} onClick={(e) => e.stopPropagation()}>
                        <div className="md-modal-header">
                            <h3>Create New Exam</h3>
                            <button className="md-icon-btn" onClick={() => setShowModal(false)}>
                                <X size={20} />
                            </button>
                        </div>

                        {formError && (
                            <div className="md-alert md-alert-error" style={{ marginBottom: '16px' }}>
                                <AlertCircle size={16} />
                                <span>{formError}</span>
                            </div>
                        )}

                        <form onSubmit={handleCreateExam}>
                            <div className="md-form-group">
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

                            <div className="md-form-group">
                                <label>Custom Exam Code (Optional)</label>
                                <input
                                    type="text"
                                    className="md-input"
                                    placeholder="e.g. CS101-A (leave empty to auto-generate)"
                                    value={customCode}
                                    onChange={(e) => setCustomCode(e.target.value)}
                                />
                                <span className="md-help-text">Students enter this code on their app to join.</span>
                            </div>

                            <div className="md-form-group">
                                <label>Initial Status</label>
                                <select
                                    className="md-select"
                                    value={status}
                                    onChange={(e) => setStatus(e.target.value)}
                                >
                                    <option value="active">Active (Ready for Candidates)</option>
                                    <option value="draft">Draft (Saved for later)</option>
                                </select>
                            </div>

                            <div className="md-form-group">
                                <label style={{ fontWeight: 600, color: 'var(--text-main)' }}>Exam Environment & Proctoring Mode *</label>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '6px' }}>
                                    <div
                                        onClick={() => setExamType('online')}
                                        style={{
                                            border: examType === 'online' ? '2px solid var(--primary)' : '1px solid var(--border-color)',
                                            background: examType === 'online' ? 'var(--primary-soft)' : 'var(--bg-surface)',
                                            borderRadius: '8px',
                                            padding: '12px',
                                            cursor: 'pointer',
                                            transition: 'all 0.15s ease'
                                        }}
                                    >
                                        <div style={{ fontWeight: 600, fontSize: '13px', color: examType === 'online' ? 'var(--primary)' : 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Globe size={15} />
                                            <span>Remote Online Exam</span>
                                        </div>
                                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.35 }}>
                                            Full AI Vision, Eye Tracking, Mic & Audio. Ideal for home/remote students.
                                        </div>
                                    </div>
                                    <div
                                        onClick={() => setExamType('physical_lab')}
                                        style={{
                                            border: examType === 'physical_lab' ? '2px solid var(--primary)' : '1px solid var(--border-color)',
                                            background: examType === 'physical_lab' ? 'var(--primary-soft)' : 'var(--bg-surface)',
                                            borderRadius: '8px',
                                            padding: '12px',
                                            cursor: 'pointer',
                                            transition: 'all 0.15s ease'
                                        }}
                                    >
                                        <div style={{ fontWeight: 600, fontSize: '13px', color: examType === 'physical_lab' ? 'var(--primary)' : 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Building2 size={15} />
                                            <span>On-Campus Lab Exam</span>
                                        </div>
                                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.35 }}>
                                            No Cam/Mic Needed. USB Guard, Clipboard Block & Process Lockdown.
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="md-form-group">
                                <label>Exam Duration (Minutes)</label>
                                <select
                                    className="md-select"
                                    value={durationMinutes}
                                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                                >
                                    <option value={30}>30 Minutes</option>
                                    <option value={60}>60 Minutes (1 Hour)</option>
                                    <option value={90}>90 Minutes (1.5 Hours)</option>
                                    <option value={120}>120 Minutes (2 Hours)</option>
                                    {/* <option value={0}>Untimed / Unlimited</option> */}
                                </select>
                            </div>

                            <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                                <input type="checkbox" checked={requireSecondaryCamera} onChange={e => setRequireSecondaryCamera(e.target.checked)} />
                                <span>Require secondary phone camera <small>(verified placement before entry; alerts and snapshots only)</small></span>
                            </label>
                            {/* Proctoring Rules Configuration */}
                            <div style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
                                <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-main)', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                    <Settings size={15} style={{ color: 'var(--primary)' }} />
                                    <span>Proctoring Rules & AI Strictness Settings</span>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                        <input
                                            type="checkbox"
                                            checked={detectCellPhone}
                                            onChange={(e) => setDetectCellPhone(e.target.checked)}
                                        />
                                        <Smartphone size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                        <span>Mobile Phone AI Detection</span>
                                    </label>

                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                        <input
                                            type="checkbox"
                                            checked={detectMultiplePersons}
                                            onChange={(e) => setDetectMultiplePersons(e.target.checked)}
                                        />
                                        <Users size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                        <span>Multiple Persons Detection</span>
                                    </label>

                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                        <input
                                            type="checkbox"
                                            checked={enforceAppWhitelist}
                                            onChange={(e) => setEnforceAppWhitelist(e.target.checked)}
                                        />
                                        <Monitor size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                        <span>App Whitelist Enforcement</span>
                                    </label>

                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: 'var(--text-main)' }}>
                                        <input
                                            type="checkbox"
                                            checked={detectLookingAway}
                                            onChange={(e) => setDetectLookingAway(e.target.checked)}
                                        />
                                        <Eye size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                        <span>Gaze / Looking Away Alerts</span>
                                    </label>
                                </div>

                                <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-color)' }}>
                                    <label style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                                        <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                                        <span>High-Risk Alert Threshold for Teacher Review</span>
                                    </label>
                                    <select
                                        className="md-select"
                                        value={autoTerminateRiskScore}
                                        onChange={(e) => setAutoTerminateRiskScore(Number(e.target.value))}
                                        style={{ fontSize: '13px', padding: '6px 10px' }}
                                    >
                                        <option value={60}>High Sensitivity (Alert Teacher at Risk Score &ge; 60)</option>
                                        <option value={75}>Standard Sensitivity (Alert Teacher at Risk Score &ge; 75 - Default)</option>
                                        <option value={90}>Low Sensitivity (Alert Teacher at Risk Score &ge; 90)</option>
                                        <option value={0}>Standard Alerts Only</option>
                                    </select>
                                    <span className="md-help-text" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>
                                        Highlights candidate in student roster for immediate teacher review & manual action.
                                    </span>
                                </div>
                            </div>

                            {/* Allowed Software & Tools Configuration */}
                            <div style={{ background: 'var(--bg-base)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '14px', marginBottom: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                                    <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                        <Monitor size={15} style={{ color: 'var(--primary)' }} />
                                        <span>Permitted Software & Coding Tools (Optional)</span>
                                    </div>
                                    <span style={{ fontSize: '12px', fontWeight: 600, color: allowedApps.length > 0 ? 'var(--success)' : 'var(--text-muted)' }}>
                                        {allowedApps.length > 0 ? `${allowedApps.length} Permitted` : 'Full Lockdown (Default)'}
                                    </span>
                                </div>
                                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 10px 0' }}>
                                    Select tools required for this exam (e.g. C++ programming, essays, math). Students running these selected applications will not be blocked.
                                </p>

                                <label htmlFor="permitted-files" className="md-help-text">Approved existing files (optional; one exact candidate-PC path per line)</label>
                                <textarea id="permitted-files" className="md-input" rows={2}
                                    value={permittedFiles} onChange={event => setPermittedFiles(event.target.value)}
                                    placeholder={'C:\\ExamMaterials\\template.docx'} style={{ marginBottom: '8px', width: '95%' }} />
                                <p className="md-help-text" style={{ margin: '0 0 12px' }}>Other existing documents remain restricted. Approving a file does not permit its application; select that tool below.</p>
                                {/* Preset Tiles */}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '8px', marginBottom: '12px' }}>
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
                                                    borderRadius: '6px',
                                                    border: isSelected ? '1.5px solid var(--primary)' : '1px solid var(--border-color)',
                                                    background: isSelected ? 'var(--primary-soft)' : 'var(--bg-surface)',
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
                                <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-main)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <Plus size={13} />
                                        <span>Add Custom Application / Tool</span>
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <input
                                            type="text"
                                            className="md-input"
                                            placeholder="Software Name (e.g. Packet Tracer)"
                                            value={customAppName}
                                            onChange={(e) => setCustomAppName(e.target.value)}
                                            style={{ fontSize: '12px', padding: '6px 10px' }}
                                        />
                                        <input
                                            type="text"
                                            className="md-input"
                                            placeholder="Executable (e.g. packettracer.exe)"
                                            value={customAppExe}
                                            onChange={(e) => setCustomAppExe(e.target.value)}
                                            style={{ fontSize: '12px', padding: '6px 10px' }}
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

                                    {/* Custom Apps Added Display */}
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
                            </div>

                            <div className="md-form-group">
                                <label>Upload Question Paper (PDF / DOCX)</label>
                                <input
                                    type="file"
                                    className="md-file-input"
                                    accept=".pdf,.docx,.doc"
                                    onChange={(e) => setPaperFile(e.target.files[0] || null)}
                                />
                            </div>

                            <div className="md-modal-actions">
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
