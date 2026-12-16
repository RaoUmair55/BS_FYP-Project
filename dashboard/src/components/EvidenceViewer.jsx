import { sideCameraLabels, violationSourceLabel } from '../utils/violationLabels';
import AudioEvidence from './AudioEvidence';
import React, { useEffect, useState, useMemo } from 'react';
import { getViolations } from '../services/api';
import { assetUrl } from '../services/api';
import { 
    Check, X, Clock, CheckCircle, XCircle, Eye, EyeOff, Camera, CameraOff, AlertTriangle, 
    ShieldCheck, FileText, FolderOpen, Download, Paperclip, AlertOctagon, MessageSquare, 
    Send, User, UserX, AlertCircle, Image, Maximize2, ChevronDown, ChevronUp,
    Layers, Filter, Sparkles, Smartphone, Monitor, Users, Copy, CheckCheck, ExternalLink, FileCode, Volume2, Mic, RefreshCw, Printer
} from 'lucide-react';
import { useAuth, getInMemoryToken } from '../context/AuthContext';
import notify from '../utils/notify';
import ModalPortal from './ModalPortal';
import './Components.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function formatType(typeStr, details = {}) {
    if (sideCameraLabels[typeStr]) return sideCameraLabels[typeStr];
    if (!typeStr) return "Unknown";
    if (typeStr === 'head_turn_away') {
        if (details?.reason) return details.reason;
        if (details?.direction === 'left') return "Looking Left";
        if (details?.direction === 'right') return "Looking Right";
        if (details?.direction === 'down') return "Looking Down (Desk Gaze)";
        return "Head Turn Away";
    }
    if (typeStr === 'unauthorized_object') {
        if (details?.object_class) {
            return `Unauthorized ${details.object_class.charAt(0).toUpperCase() + details.object_class.slice(1)}`;
        }
        return "Unauthorized Object";
    }
    if (typeStr === 'second_person_detected') {
        return "Second Person Detected";
    }
    if (typeStr === 'second_voice_detected') {
        const sim = details?.similarity_score !== undefined ? ` (${Math.round(details.similarity_score * 100)}% match)` : '';
        return `Possible Unfamiliar Speaker${sim}`;
    }
    if (typeStr === 'no_face_detected') {
        return "No Face in View";
    }
    if (typeStr === 'pre_existing_file' || (typeStr === 'unauthorized_app' && (details?.reason?.toLowerCase().includes('pre-existing') || details?.fileName))) {
        const fileTarget = details?.fileName || (details?.reason ? details.reason.split(':').pop().trim() : '');
        const appName = details?.object_class ? ` in ${details.object_class}` : '';
        return fileTarget ? `Pre-Existing File: ${fileTarget}${appName}` : `Pre-Existing File Opened${appName}`;
    }
    if (typeStr === 'unauthorized_app') {
        if (details?.object_class) {
            return `Unauthorized App (${details.object_class})`;
        }
        return "Unauthorized Application";
    }
    if (typeStr === 'camera_occluded_or_dark') {
        return "Camera Occluded / Feed Dark";
    }
    return typeStr.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function getCategoryInfo(typeStr, details = {}) {
    if (!typeStr) return { key: 'other', label: 'General Alert', Icon: AlertTriangle, color: 'var(--text-muted)', badgeBg: 'var(--bg-muted)' };
    if (typeStr === 'pre_existing_file' || details?.reason?.toLowerCase().includes('pre-existing') || details?.fileName) {
        return { 
            key: 'files',
            label: 'Pre-Existing File', 
            Icon: FolderOpen, 
            color: 'var(--warning)', 
            badgeBg: 'var(--warning-soft)' 
        };
    }
    if (typeStr.includes('voice') || typeStr.includes('speech') || typeStr.includes('audio')) {
        return { 
            key: 'voice', 
            label: 'Voice / Speech', 
            Icon: Mic, 
            color: '#0d9488', 
            badgeBg: 'rgba(13, 148, 136, 0.15)' 
        };
    }
    if (typeStr.includes('object') || typeStr.includes('phone') || details?.object_class) {
        const item = details?.object_class ? details.object_class.toLowerCase() : 'Mobile / Object';
        return { 
            key: 'objects',
            label: item.charAt(0).toUpperCase() + item.slice(1), 
            Icon: Smartphone, 
            color: 'var(--danger)', 
            badgeBg: 'var(--danger-soft)' 
        };
    }
    if (typeStr.includes('head') || typeStr.includes('turn') || typeStr.includes('gaze')) {
        return { key: 'head', label: 'Head / Gaze Turn', Icon: User, color: 'var(--warning)', badgeBg: 'var(--warning-soft)' };
    }
    if (typeStr.includes('second_person') || typeStr.includes('multiple_faces')) {
        return { key: 'people', label: 'Second Person', Icon: Users, color: 'var(--danger)', badgeBg: 'var(--danger-soft)' };
    }
    if (typeStr.includes('no_face')) {
        return { key: 'noface', label: 'Face Missing', Icon: EyeOff, color: 'var(--danger)', badgeBg: 'var(--warning-soft)' };
    }
    if (typeStr.includes('app') || typeStr.includes('window')) {
        return { key: 'app', label: 'App Switch', Icon: Monitor, color: '#4338ca', badgeBg: 'var(--primary-soft)' };
    }
    if (typeStr.includes('camera') || typeStr.includes('dark')) {
        return { key: 'camera', label: 'Camera Feed Dark', Icon: CameraOff, color: 'var(--text-muted)', badgeBg: 'var(--bg-muted)' };
    }
    return { key: 'other', label: 'Suspicious Activity', Icon: AlertTriangle, color: 'var(--warning)', badgeBg: 'var(--warning-soft)' };
}

export default function EvidenceViewer({ sessionId, liveViolations = [], secondaryCameraMeta = null, initialTab = null, isExamEnded = false }) {
    const { authFetch } = useAuth();
    const [mainTab, setMainTab] = useState(initialTab || 'submission'); // 'submission', 'evidence', 'identity'
    const [history, setHistory] = useState([]);
    const [loading, setLoading] = useState(false);
    const [sessionData, setSessionData] = useState(null);
    const [submissions, setSubmissions] = useState([]);
    const [copiedSubId, setCopiedSubId] = useState(null);
    const [cameraActionLoading, setCameraActionLoading] = useState(false);
    const [sideSnapshotLoading, setSideSnapshotLoading] = useState(false);
    const [showDismissedLogs, setShowDismissedLogs] = useState(false);
    const [downloadingSubId, setDownloadingSubId] = useState(null);
    const [previewModal, setPreviewModal] = useState(null);
    const [copiedModalContent, setCopiedModalContent] = useState(false);

    const handleCopyAnswer = (text, id) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopiedSubId(id);
        setTimeout(() => setCopiedSubId(null), 2500);
    };

    const handleDownloadFile = async (sub) => {
        if (!sub || !sub.filePath) return;
        const subId = sub._id || sub.sessionId;
        setDownloadingSubId(subId);
        try {
            const targetUrl = assetUrl(sub.filePath.startsWith('http') ? sub.filePath : `${API_BASE_URL}${sub.filePath}`);
            const token = getInMemoryToken();
            const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
            const response = await fetch(targetUrl, { headers });
            if (!response.ok) throw new Error('Download failed');
            const blob = await response.blob();
            const blobUrl = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = sub.filename || `candidate_solution_${sub.sessionId || 'file'}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
        } catch (err) {
            console.error('Error downloading file:', err);
            window.open(assetUrl(sub.filePath.startsWith('http') ? sub.filePath : `${API_BASE_URL}${sub.filePath}`), '_blank');
        } finally {
            setDownloadingSubId(null);
        }
    };

    const handlePreviewFile = async (sub) => {
        if (!sub || !sub.filePath) return;
        const filename = sub.filename || 'file';
        const ext = filename.split('.').pop().toLowerCase();
        const targetUrl = assetUrl(sub.filePath.startsWith('http') ? sub.filePath : `${API_BASE_URL}${sub.filePath}`);

        const codeExtensions = ['py', 'c', 'cpp', 'java', 'cs', 'js', 'jsx', 'ts', 'tsx', 'html', 'css', 'json', 'sql', 'txt', 'md', 'php', 'rb', 'go', 'rs', 'sh', 'xml', 'yaml', 'yml', 'env', 'ini', 'log'];
        const imageExtensions = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp'];
        
        if (codeExtensions.includes(ext)) {
            setPreviewModal({
                open: true,
                loading: true,
                type: 'code',
                filename: filename,
                ext: ext,
                size: sub.fileSize,
                sub: sub
            });
            try {
                const token = getInMemoryToken();
                const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
                const res = await fetch(targetUrl, { headers });
                if (!res.ok) throw new Error('Failed to load file preview');
                const text = await res.text();
                setPreviewModal(prev => prev ? { ...prev, loading: false, content: text } : null);
            } catch (e) {
                setPreviewModal(prev => prev ? { ...prev, loading: false, error: 'Could not load text preview.' } : null);
            }
        } else if (ext === 'pdf') {
            setPreviewModal({
                open: true,
                loading: false,
                type: 'pdf',
                filename: filename,
                ext: ext,
                url: targetUrl,
                size: sub.fileSize,
                sub: sub
            });
        } else if (imageExtensions.includes(ext)) {
            setPreviewModal({
                open: true,
                loading: false,
                type: 'image',
                filename: filename,
                ext: ext,
                url: targetUrl,
                size: sub.fileSize,
                sub: sub
            });
        } else {
            setPreviewModal({
                open: true,
                loading: false,
                type: 'document',
                filename: filename,
                ext: ext,
                url: targetUrl,
                size: sub.fileSize,
                sub: sub
            });
        }
    };

    // Filtering & Categorized Accordion States
    const [categoryFilter, setCategoryFilter] = useState('all'); // 'all', 'objects', 'head', 'people', 'noface', 'app'
    const [groupByCategory, setGroupByCategory] = useState(true);
    const [expandedCategoryKeys, setExpandedCategoryKeys] = useState(new Set());
    const [modalImageSrc, setModalImageSrc] = useState(null);

    // Live Candidate Action States
    const [showWarnModal, setShowWarnModal] = useState(false);
    const [warnMessage, setWarnMessage] = useState('');
    const [warnSuccess, setWarnSuccess] = useState(false);

    const [showTerminateModal, setShowTerminateModal] = useState(false);
    const [terminateReason, setTerminateReason] = useState('');
    const [actionSubmitting, setActionSubmitting] = useState(false);

    const fetchHistory = () => {
        if (!sessionId) return;
        setLoading(true);
        getViolations(sessionId)
            .then(res => {
                setHistory(res.data);
                setLoading(false);
            })
            .catch(err => {
                console.error("Error fetching evidence:", err);
                setLoading(false);
            });
    };

    const fetchSessionData = () => {
        if (!sessionId) return;
        authFetch(`${API_BASE_URL}/sessions/${sessionId}/status`)
            .then(res => {
                if (res.ok) return res.json();
                // Fallback to active sessions
                return authFetch(`${API_BASE_URL}/sessions/active`)
                    .then(r => r.json())
                    .then(data => Array.isArray(data) ? data.find(item => String(item._id || item.sessionId) === String(sessionId)) : null);
            })
            .then(s => {
                if (s) setSessionData(s);
            })
            .catch(err => console.error("Error fetching session info:", err));
    };

    const fetchSubmissions = () => {
        if (!sessionId) return;
        authFetch(`${API_BASE_URL}/submissions/${sessionId}`)
            .then(res => res.json())
            .then(data => {
                if (Array.isArray(data)) {
                    setSubmissions(data);
                    if (data.length > 0 && !initialTab) {
                        setMainTab('submission');
                    }
                }
            })
            .catch(err => console.error("Error fetching submissions:", err));
    };

    useEffect(() => {
        if (initialTab) setMainTab(initialTab);
    }, [initialTab, sessionId]);

    useEffect(() => {
        fetchHistory();
        fetchSessionData();
        fetchSubmissions();
    }, [sessionId]);

    // Real-time synchronization with live socket violations
    useEffect(() => {
        if (!liveViolations || liveViolations.length === 0 || !sessionId) return;

        setHistory(prev => {
            let updated = [...prev];
            let hasChanges = false;

            liveViolations.forEach(liveV => {
                if (String(liveV.sessionId) === String(sessionId)) {
                    const existingIdx = updated.findIndex(item => String(item._id) === String(liveV._id));
                    if (existingIdx === -1) {
                        updated.unshift(liveV);
                        hasChanges = true;
                    }
                }
            });

            return hasChanges ? updated : prev;
        });
    }, [liveViolations, sessionId]);

    const handleReviewAction = async (violationId, decision) => {
        // Optimistically update local timeline state
        setHistory(prev => prev.map(v => {
            if (v._id === violationId) {
                return {
                    ...v,
                    reviewed: true,
                    decision: decision,
                    reviewedAt: new Date().toISOString()
                };
            }
            return v;
        }));

        try {
            const res = await authFetch(`${API_BASE_URL}/violations/${violationId}/review`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    reviewed: true,
                    decision: decision
                })
            });

            if (res.ok) {
                fetchHistory();
            }
        } catch (err) {
            console.error('Error updating review:', err);
        }
    };

    const handleCameraVerificationAction = async (status, note = '') => {
        if (!sessionId) return;
        setCameraActionLoading(true);

        const previousStatus = sessionData?.cameraVerificationStatus;
        setSessionData(prev => prev ? ({ ...prev, cameraVerificationStatus: status }) : prev);

        try {
            const res = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/camera-verification`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status, note })
            });

            if (res.ok) {
                const data = await res.json();
                setSessionData(data.session);
                fetchHistory();
                if (status === 'verified') notify.success('Identity Approved', 'Candidate verification photo marked as verified.');
                else if (status === 'flagged') notify.warning('Identity Flagged', 'Candidate verification status marked as flagged.');
                else notify.info('Re-verification Requested', 'Candidate will be prompted to capture a fresh photo.');
            } else {
                setSessionData(prev => prev ? ({ ...prev, cameraVerificationStatus: previousStatus }) : prev);
                const errData = await res.json().catch(() => ({}));
                notify.error('Verification Update Failed', errData.error || 'Could not update camera verification.');
            }
        } catch (err) {
            console.error('Error updating camera verification:', err);
            setSessionData(prev => prev ? ({ ...prev, cameraVerificationStatus: previousStatus }) : prev);
            notify.error('Verification Update Failed', err.message || 'Network error while updating verification.');
        } finally {
            setCameraActionLoading(false);
        }
    };

    const handleRequestFreshPhoto = async () => {
        if (!sessionId) return;
        setCameraActionLoading(true);
        try {
            const res = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/request-camera-photo`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: 'Examiner requested a fresh identity snapshot.' })
            });
            if (res.ok) {
                setSessionData(prev => prev ? ({ ...prev, cameraVerificationStatus: 're_verify' }) : prev);
                notify.info('Fresh Photo Requested', 'Candidate app will prompt for a new live verification snapshot.');
            } else {
                const errData = await res.json().catch(() => ({}));
                notify.error('Request Failed', errData.error || 'Could not request a fresh photo.');
            }
        } catch (err) {
            console.error('Error requesting camera photo:', err);
            notify.error('Request Failed', err.message || 'Network error while requesting photo.');
        } finally {
            setCameraActionLoading(false);
        }
    };

    const handleRequestDeskSnapshot = async () => {
        if (!sessionId) return;
        setSideSnapshotLoading(true);
        try {
            const res = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/request-side-snapshot`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            if (res.ok) {
                notify.info('Desk Check Requested', 'Phone camera will capture a fresh desk reference photo.');
                setTimeout(fetchSessionData, 2500);
            } else {
                const errData = await res.json().catch(() => ({}));
                notify.error('Desk Check Failed', errData.error || 'Secondary camera is not currently connected.');
            }
        } catch (err) {
            console.error('Error requesting desk snapshot:', err);
            notify.error('Desk Check Failed', err.message || 'Network error while requesting desk check.');
        } finally {
            setSideSnapshotLoading(false);
        }
    };

    // Close open EvidenceViewer modals / lightbox with Escape key
    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key !== 'Escape') return;
            if (modalImageSrc) setModalImageSrc(null);
            else if (previewModal) setPreviewModal(null);
            else if (showWarnModal) setShowWarnModal(false);
            else if (showTerminateModal) setShowTerminateModal(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [modalImageSrc, previewModal, showWarnModal, showTerminateModal]);

    const handleSendWarning = async (e) => {
        e.preventDefault();
        if (!warnMessage.trim() || !sessionId) return;

        setActionSubmitting(true);
        try {
            const res = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/warn`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: warnMessage })
            });

            if (res.ok) {
                notify.success('Warning Sent', 'Candidate has been notified in real time.');
                setWarnSuccess(true);
                setTimeout(() => {
                    setWarnSuccess(false);
                    setShowWarnModal(false);
                    setWarnMessage('');
                    fetchSessionData();
                }, 1200);
            } else {
                const errData = await res.json().catch(() => ({}));
                notify.error('Warning Failed', errData.error || 'Could not deliver warning to candidate.');
            }
        } catch (err) {
            console.error('Failed to send warning:', err);
            notify.error('Warning Failed', err.message || 'Network error while sending warning.');
        } finally {
            setActionSubmitting(false);
        }
    };

    const handleTerminate = async (e) => {
        e.preventDefault();
        if (!terminateReason.trim() || !sessionId) return;

        setActionSubmitting(true);
        try {
            const res = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/terminate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: terminateReason })
            });

            if (res.ok) {
                notify.warning('Session Terminated', 'Candidate session has been locked and terminated.');
                setShowTerminateModal(false);
                setTerminateReason('');
                fetchSessionData();
            } else {
                const errData = await res.json().catch(() => ({}));
                notify.error('Termination Failed', errData.error || 'Could not terminate candidate session.');
            }
        } catch (err) {
            console.error('Failed to terminate candidate:', err);
            notify.error('Termination Failed', err.message || 'Network error while terminating session.');
        } finally {
            setActionSubmitting(false);
        }
    };

    const toggleCategoryExpand = (catKey) => {
        setExpandedCategoryKeys(prev => {
            const next = new Set(prev);
            if (next.has(catKey)) next.delete(catKey);
            else next.add(catKey);
            return next;
        });
    };

    // Filter active and dismissed violations
    const activeViolations = useMemo(() => {
        return history.filter(v => v.decision !== 'dismissed');
    }, [history]);

    const dismissedViolations = useMemo(() => {
        return history.filter(v => v.decision === 'dismissed');
    }, [history]);

    // Apply Category Filter
    const filteredActiveViolations = useMemo(() => {
        if (categoryFilter === 'all') return activeViolations;
        return activeViolations.filter(v => {
            const cat = getCategoryInfo(v.type, v.details);
            return cat.key === categoryFilter;
        });
    }, [activeViolations, categoryFilter]);

    // Group active violations into Category Bundles
    const categorizedBundles = useMemo(() => {
        const bundleMap = new Map();

        filteredActiveViolations.forEach(v => {
            const cat = getCategoryInfo(v.type, v.details);
            const bundleKey = cat.key;

            if (!bundleMap.has(bundleKey)) {
                bundleMap.set(bundleKey, {
                    key: bundleKey,
                    label: cat.label,
                    Icon: cat.Icon,
                    color: cat.color,
                    badgeBg: cat.badgeBg,
                    items: [],
                    maxSeverity: v.severity || 1,
                    unreviewedCount: 0,
                    latePendingCount: 0,
                    latestTimestamp: v.timestamp
                });
            }

            const bundle = bundleMap.get(bundleKey);
            bundle.items.push(v);
            if (Number(v.severity) > Number(bundle.maxSeverity)) {
                bundle.maxSeverity = v.severity;
            }
            if (!v.reviewed) {
                bundle.unreviewedCount += 1;
            }
            if (v.receivedLate && v.decision !== 'confirmed' && v.decision !== 'dismissed') {
                bundle.latePendingCount += 1;
            }
            if (new Date(v.timestamp) > new Date(bundle.latestTimestamp)) {
                bundle.latestTimestamp = v.timestamp;
            }
        });

        return Array.from(bundleMap.values()).sort((a, b) => (b.latePendingCount - a.latePendingCount) || (b.maxSeverity - a.maxSeverity));
    }, [filteredActiveViolations]);

    // Auto-expand categories containing unreviewed late-arriving evidence so the teacher sees it immediately
    useEffect(() => {
        const lateKeys = categorizedBundles.filter(b => b.latePendingCount > 0).map(b => b.key);
        if (lateKeys.length > 0) {
            setExpandedCategoryKeys(prev => {
                const next = new Set(prev);
                lateKeys.forEach(k => next.add(k));
                return next;
            });
        }
    }, [categorizedBundles]);

    if (!sessionId) {
        return (
            <div className="md-card evidence-card">
                <div className="md-empty-card" style={{ border: 'none', background: 'transparent' }}>
                    <Eye size={36} className="md-empty-icon" />
                    <p style={{ margin: 0 }}>Select a candidate from the left list to review violation evidence.</p>
                </div>
            </div>
        );
    }

    if (loading) return (
        <div className="md-card evidence-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div className="skeleton-line" style={{ width: '48%', height: '22px' }} />
            <div style={{ display: 'flex', gap: '10px' }}>
                <div className="skeleton-line" style={{ width: '120px', height: '32px', borderRadius: '9999px' }} />
                <div className="skeleton-line" style={{ width: '140px', height: '32px', borderRadius: '9999px' }} />
                <div className="skeleton-line" style={{ width: '130px', height: '32px', borderRadius: '9999px' }} />
            </div>
            <div className="skeleton-box" style={{ height: '110px' }} />
            <div className="skeleton-box" style={{ height: '110px' }} />
        </div>
    );

    const rawCameraPhotoUrl = sessionData?.cameraVerificationPhoto 
        ? (sessionData.cameraVerificationPhoto.startsWith('http://') || sessionData.cameraVerificationPhoto.startsWith('https://')
            ? sessionData.cameraVerificationPhoto
            : `${API_BASE_URL.replace(/\/$/, '')}/${sessionData.cameraVerificationPhoto.replace(/^\//, '')}`)
        : null;
    const cameraPhotoUrl = rawCameraPhotoUrl ? assetUrl(rawCameraPhotoUrl) : null;
    const cameraStatus = sessionData?.cameraVerificationStatus || 'none';
    const cameraStatusBadge = !cameraPhotoUrl
        ? { short: 'No Photo', full: 'No Verification Photo', bg: 'var(--bg-muted)', color: 'var(--text-muted)', cardBg: 'var(--warning-soft)', cardColor: 'var(--warning)' }
        : cameraStatus === 'verified'
        ? { short: 'Verified', full: 'Photo Verified', bg: 'var(--success-soft)', color: 'var(--success)', cardBg: 'var(--success-soft)', cardColor: 'var(--success)' }
        : cameraStatus === 'flagged' || cameraStatus === 'rejected'
        ? { short: 'Flagged', full: 'Verification Flagged', bg: 'var(--danger-soft)', color: 'var(--danger)', cardBg: 'var(--danger-soft)', cardColor: 'var(--danger)' }
        : cameraStatus === 're_verify'
        ? { short: 'Re-verify', full: 'Re-verification Requested', bg: 'var(--warning-soft)', color: 'var(--warning)', cardBg: 'var(--warning-soft)', cardColor: 'var(--warning)' }
        : { short: 'Pending', full: 'Pending Review', bg: 'var(--warning-soft)', color: 'var(--warning)', cardBg: 'var(--warning-soft)', cardColor: 'var(--warning)' };
    const isTerminated = sessionData?.status === 'terminated';
    const sideCam = sessionData?.secondaryCamera || null;
    const showSideCameraCard = Boolean(sessionData?.requireSecondaryCamera || sideCam?.paired || secondaryCameraMeta);
    const sideCamStatus = secondaryCameraMeta?.status || sideCam?.status || 'not_paired';
    const sideCamFixedStand = Boolean(secondaryCameraMeta?.fixedStandMode ?? sideCam?.fixedStandMode);
    const rawSideRefPhoto = secondaryCameraMeta?.referencePhoto ?? sideCam?.referencePhoto ?? null;
    const sideCamRefPhotoUrl = rawSideRefPhoto
        ? assetUrl(rawSideRefPhoto.startsWith('http://') || rawSideRefPhoto.startsWith('https://')
            ? rawSideRefPhoto
            : `${API_BASE_URL.replace(/\/$/, '')}/${rawSideRefPhoto.replace(/^\//, '')}`)
        : null;
    const sideCamRefPhotoAt = secondaryCameraMeta?.referencePhotoAt || sideCam?.referencePhotoAt || null;

    const studentDisplayName = sessionData?.studentName || sessionData?.studentId || 'Candidate';
    const rollDisplay = sessionData?.rollNumber ? ` (${sessionData.rollNumber})` : (sessionData?.studentId && sessionData.studentId !== sessionData.studentName ? ` (${sessionData.studentId})` : '');

    const handleExportStudentReport = () => {
        const esc = (v) => String(v ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

        const resolveImg = (rawPath) => {
            if (!rawPath) return null;
            const full = (rawPath.startsWith('http://') || rawPath.startsWith('https://'))
                ? rawPath
                : `${API_BASE_URL.replace(/\/$/, '')}/${String(rawPath).replace(/^\//, '')}`;
            return assetUrl(full);
        };

        const score = Number(sessionData?.riskScore ?? sessionData?.finalRiskScore ?? 0);
        const riskTier = score >= 60 ? 'High Risk' : score >= 30 ? 'Moderate Risk' : 'Low Risk';
        const riskColor = score >= 60 ? '#dc2626' : score >= 30 ? '#d97706' : '#059669';
        const statusLabel = isTerminated ? 'Terminated' : (sessionData?.status ? String(sessionData.status).toUpperCase() : 'ACTIVE');
        const confirmedCount = activeViolations.filter(v => v.decision === 'confirmed').length;
        const pendingCount = activeViolations.filter(v => !v.reviewed).length;
        const rollNum = sessionData?.rollNumber || sessionData?.studentId || 'N/A';
        const startStr = sessionData?.startTime ? new Date(sessionData.startTime).toLocaleString() : 'N/A';
        const endStr = sessionData?.endTime ? new Date(sessionData.endTime).toLocaleString() : (isTerminated ? 'Terminated' : 'In Progress');

        const violationsRows = activeViolations.length === 0
            ? '<tr><td colspan="6" style="text-align:center;color:#64748b;padding:14px;">No active violations recorded for this candidate.</td></tr>'
            : activeViolations.map(v => {
                const thumbUrl = resolveImg(v.screenshotPath);
                const decisionBadge = v.decision === 'confirmed'
                    ? '<span style="color:#dc2626;font-weight:700;">Confirmed</span>'
                    : '<span style="color:#64748b;">Pending</span>';
                const detailReason = v.details?.reason || v.details?.object_class || '';
                return `<tr>
                    <td style="white-space:nowrap;">${esc(v.timestamp ? new Date(v.timestamp).toLocaleTimeString() : '')}</td>
                    <td><strong>${esc(formatType(v.type, v.details))}</strong>${detailReason ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${esc(detailReason)}</div>` : ''}</td>
                    <td>${esc(violationSourceLabel(v.source))}</td>
                    <td style="text-align:center;font-weight:700;">${esc(v.severity ?? '-')}</td>
                    <td>${decisionBadge}</td>
                    <td style="text-align:center;">${thumbUrl ? `<img src="${esc(thumbUrl)}" alt="Evidence" style="width:92px;height:58px;object-fit:cover;border-radius:4px;border:1px solid #cbd5e1;" />` : '<span style="color:#94a3b8;font-size:11px;">None</span>'}</td>
                </tr>`;
            }).join('');

        const submissionSection = submissions.length === 0
            ? '<p style="color:#64748b;font-size:13px;margin:0;">No exam submission recorded yet.</p>'
            : submissions.map((sub, idx) => {
                const diagUrl = resolveImg(sub.diagramPath);
                const answerSnippet = sub.answerText ? (sub.answerText.length > 1500 ? `${sub.answerText.slice(0, 1500)}…` : sub.answerText) : '';
                return `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin-bottom:10px;background:#f8fafc;">
                    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;font-size:12.5px;">
                        <span><strong>Submission #${idx + 1}</strong> &bull; ${esc(sub.uploadedAt ? new Date(sub.uploadedAt).toLocaleString() : 'N/A')}${sub.autoSubmitted ? ' (Auto-Submitted)' : ''}</span>
                        <span><strong>Status:</strong> ${esc(sub.reviewStatus || 'ungraded')} ${sub.marks ? `&bull; <strong>Marks:</strong> ${esc(sub.marks)}` : ''}</span>
                    </div>
                    ${sub.teacherNote ? `<div style="font-size:12px;margin-bottom:8px;color:#1e293b;"><strong>Teacher Note:</strong> ${esc(sub.teacherNote)}</div>` : ''}
                    ${sub.filename ? `<div style="font-size:12px;margin-bottom:8px;color:#334155;"><strong>Attached File:</strong> ${esc(sub.filename)}</div>` : ''}
                    ${answerSnippet ? `<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:6px;padding:10px;font-size:12px;white-space:pre-wrap;color:#0f172a;margin-bottom:${diagUrl ? '10px' : '0'};">${esc(answerSnippet)}</div>` : ''}
                    ${diagUrl ? `<div><div style="font-size:11.5px;font-weight:700;color:#475569;margin-bottom:4px;">Submitted Diagram Whiteboard:</div><img src="${esc(diagUrl)}" alt="Diagram Whiteboard" style="max-width:100%;max-height:240px;border:1px solid #cbd5e1;border-radius:6px;background:#ffffff;" /></div>` : ''}
                </div>`;
            }).join('');

        const photosHtml = (cameraPhotoUrl || sideCamRefPhotoUrl) ? `
            <div style="display:flex;gap:14px;margin-top:12px;flex-wrap:wrap;">
                ${cameraPhotoUrl ? `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px;background:#ffffff;"><div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:5px;">Identity Verification Photo</div><img src="${esc(cameraPhotoUrl)}" alt="Identity Photo" style="width:160px;height:110px;object-fit:cover;border-radius:5px;" /></div>` : ''}
                ${sideCamRefPhotoUrl ? `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px;background:#ffffff;"><div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:5px;">Desk-Side Baseline Photo</div><img src="${esc(sideCamRefPhotoUrl)}" alt="Desk Baseline" style="width:160px;height:110px;object-fit:cover;border-radius:5px;" /></div>` : ''}
            </div>` : '';

        const reportHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>IntegrityFlow Student Report — ${esc(studentDisplayName)} (${esc(rollNum)})</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", -apple-system, Roboto, Arial, sans-serif; color: #0f172a; margin: 0; padding: 20px; background: #ffffff; line-height: 1.4; }
    .no-print { display: flex; justify-content: flex-end; gap: 10px; margin-bottom: 14px; }
    .btn { background: #1f51d6; color: #fff; border: 0; padding: 8px 16px; border-radius: 7px; font-weight: 600; cursor: pointer; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1f51d6; padding-bottom: 12px; margin-bottom: 16px; }
    .brand { font-size: 11px; font-weight: 800; letter-spacing: 0.08em; color: #1f51d6; text-transform: uppercase; }
    h1 { margin: 2px 0 4px; font-size: 20px; }
    .meta { font-size: 12px; color: #475569; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
    .stat { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .stat-label { font-size: 11px; color: #64748b; font-weight: 600; text-transform: uppercase; }
    .stat-val { font-size: 17px; font-weight: 800; margin-top: 3px; }
    h2 { font-size: 14.5px; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e2e8f0; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 8px; text-align: left; vertical-align: middle; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    tr { page-break-inside: avoid; }
    .sig { margin-top: 36px; display: flex; justify-content: space-between; font-size: 12px; color: #334155; page-break-inside: avoid; }
    .sig div { width: 42%; border-top: 1px solid #334155; padding-top: 6px; }
    @media print { body { padding: 0; } .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div class="no-print">
    <button class="btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="header">
    <div>
      <div class="brand">IntegrityFlow &bull; Individual Candidate Audit Report</div>
      <h1>${esc(studentDisplayName)} (${esc(rollNum)})</h1>
      <div class="meta">Exam Code: <strong>${esc(sessionData?.examId || 'N/A')}</strong> &bull; Session: ${esc(String(sessionId))} &bull; Status: <strong>${esc(statusLabel)}</strong></div>
      <div class="meta">Started: ${esc(startStr)} &bull; Ended: ${esc(endStr)}</div>
      ${isTerminated ? `<div class="meta" style="color:#dc2626;margin-top:3px;"><strong>Termination Reason:</strong> ${esc(sessionData?.terminationReason || 'Integrity Violation')}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <div style="font-size:11px;color:#64748b;">Generated</div>
      <div style="font-size:12px;font-weight:600;">${esc(new Date().toLocaleString())}</div>
    </div>
  </div>

  <div class="grid">
    <div class="stat">
      <div class="stat-label">Final Risk Score</div>
      <div class="stat-val" style="color:${riskColor};">${score} / 100</div>
      <div style="font-size:11px;font-weight:700;color:${riskColor};">${riskTier}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Active Violations</div>
      <div class="stat-val">${activeViolations.length}</div>
      <div style="font-size:11px;color:#64748b;">${confirmedCount} Confirmed &bull; ${pendingCount} Pending</div>
    </div>
    <div class="stat">
      <div class="stat-label">Dismissed Alerts</div>
      <div class="stat-val">${dismissedViolations.length}</div>
      <div style="font-size:11px;color:#64748b;">Excluded from risk</div>
    </div>
    <div class="stat">
      <div class="stat-label">Warnings Sent</div>
      <div class="stat-val">${sessionData?.warnings?.length || 0}</div>
      <div style="font-size:11px;color:#64748b;">Examiner alerts</div>
    </div>
  </div>
  ${photosHtml}

  <h2>Violation &amp; Evidence Timeline (${activeViolations.length})</h2>
  <table>
    <thead>
      <tr>
        <th style="width:12%;">Time</th>
        <th style="width:32%;">Violation &amp; Details</th>
        <th style="width:15%;">Source</th>
        <th style="width:8%;">Sev.</th>
        <th style="width:13%;">Review</th>
        <th style="width:20%;">Evidence</th>
      </tr>
    </thead>
    <tbody>${violationsRows}</tbody>
  </table>

  <h2>Exam Submission &amp; Evaluation</h2>
  ${submissionSection}

  <div class="sig">
    <div>Examiner Signature</div>
    <div>Date / Department Stamp</div>
  </div>
  <script>
    window.addEventListener('load', () => { setTimeout(() => window.print(), 350); });
  </script>
</body>
</html>`;

        const win = window.open('', '_blank', 'width=980,height=820');
        if (!win) {
            notify.error('Pop-up blocked', 'Please allow pop-ups in your browser to save the Student PDF Report.');
            return;
        }
        win.document.open();
        win.document.write(reportHtml);
        win.document.close();
    };

    return (
        <div className="md-card evidence-card" style={{ overflowY: 'auto', height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', flex: 1 }}>

                {/* Candidate Action Control Bar Header */}
                <div style={{ background: isTerminated ? 'var(--danger-soft)' : 'var(--primary-soft)', border: isTerminated ? '1px solid var(--danger-soft)' : '1px solid var(--primary-soft)', borderRadius: '8px', padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontWeight: 600, fontSize: '15px', color: 'var(--text-main)' }}>
                                Viewing: {studentDisplayName}{rollDisplay}
                            </span>
                            <span className={`md-badge ${isTerminated ? 'status-completed' : (isExamEnded || sessionData?.status === 'completed') ? 'status-completed' : 'status-active'}`} style={{ textTransform: 'uppercase', background: isTerminated ? 'var(--danger-bg)' : (isExamEnded || sessionData?.status === 'completed') ? 'var(--bg-muted)' : 'var(--success-bg)', color: (isExamEnded || sessionData?.status === 'completed') && !isTerminated ? 'var(--text-main)' : 'var(--text-on-color)' }}>
                                {isTerminated ? 'Terminated' : (isExamEnded || sessionData?.status === 'completed') ? 'Completed' : 'Active Live'}
                            </span>
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            Exam: <strong>{sessionData?.examId || ''}</strong> &bull; Session: <span title={String(sessionId)} style={{ cursor: 'help' }}>{String(sessionId).substring(0, 8)}...</span>
                            {sessionData?.warnings && sessionData.warnings.length > 0 && ` &bull; Warnings Sent: ${sessionData.warnings.length}`}
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            className="md-btn md-btn-sm"
                            style={{ background: 'var(--bg-surface)', color: 'var(--text-main)', border: '1px solid var(--border-color)' }}
                            onClick={handleExportStudentReport}
                            title="Generate printable Individual Student Integrity Report (PDF)"
                        >
                            <Printer size={14} />
                            <span>Student PDF</span>
                        </button>
                        {!isTerminated && !(isExamEnded || sessionData?.status === 'completed') ? (
                            <>
                                <button 
                                    className="md-btn md-btn-sm" 
                                    style={{ background: 'var(--bg-surface)', color: 'var(--primary)', border: '1px solid var(--primary)' }}
                                    onClick={() => {
                                        setWarnMessage("Please remain facing the camera directly at all times.");
                                        setShowWarnModal(true);
                                    }}
                                >
                                    <MessageSquare size={14} />
                                    <span>Send Warning</span>
                                </button>
                                <button 
                                    className="md-btn md-btn-sm" 
                                    style={{ background: 'var(--danger-bg)', color: 'var(--text-on-color)', border: 'none' }}
                                    onClick={() => setShowTerminateModal(true)}
                                >
                                    <UserX size={14} />
                                    <span>Terminate Candidate</span>
                                </button>
                            </>
                        ) : isTerminated ? (
                            <div style={{ color: 'var(--danger)', fontSize: '12px', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <AlertCircle size={14} />
                                <span>Session Terminated: "{sessionData?.terminationReason || 'Integrity Violation'}"</span>
                            </div>
                        ) : null}
                    </div>
                </div>

                {/* Segmented Top Navigation Tabs */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    borderBottom: '2px solid var(--border-color)',
                    paddingBottom: '2px',
                    marginTop: '2px',
                    marginBottom: '4px'
                }}>
                    <button
                        type="button"
                        onClick={() => setMainTab('submission')}
                        style={{
                            background: 'none',
                            border: 'none',
                            borderBottom: mainTab === 'submission' ? '3px solid var(--primary)' : '3px solid transparent',
                            padding: '8px 14px',
                            fontSize: '13.5px',
                            fontWeight: mainTab === 'submission' ? 600 : 500,
                            color: mainTab === 'submission' ? 'var(--primary)' : 'var(--text-muted)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            transition: 'all 0.15s ease',
                            marginBottom: '-2px'
                        }}
                    >
                        <FileText size={16} />
                        <span>Final Submission</span>
                        <span className="md-badge" style={{
                            fontSize: '11px',
                            padding: '2px 7px',
                            background: submissions.length > 0 ? 'var(--primary-soft)' : 'var(--bg-muted)',
                            color: submissions.length > 0 ? 'var(--primary)' : 'var(--text-muted)'
                        }}>
                            {submissions.length > 0 ? `${submissions.length} Submitted` : 'None'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setMainTab('evidence')}
                        style={{
                            background: 'none',
                            border: 'none',
                            borderBottom: mainTab === 'evidence' ? '3px solid var(--primary)' : '3px solid transparent',
                            padding: '8px 14px',
                            fontSize: '13.5px',
                            fontWeight: mainTab === 'evidence' ? 600 : 500,
                            color: mainTab === 'evidence' ? 'var(--primary)' : 'var(--text-muted)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            transition: 'all 0.15s ease',
                            marginBottom: '-2px'
                        }}
                    >
                        <AlertOctagon size={16} />
                        <span>Evidence Timeline</span>
                        <span className="md-badge" style={{
                            fontSize: '11px',
                            padding: '2px 7px',
                            background: activeViolations.length > 0 ? 'var(--danger-soft)' : 'var(--bg-muted)',
                            color: activeViolations.length > 0 ? 'var(--danger)' : 'var(--text-muted)'
                        }}>
                            {activeViolations.length}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setMainTab('identity')}
                        style={{
                            background: 'none',
                            border: 'none',
                            borderBottom: mainTab === 'identity' ? '3px solid var(--primary)' : '3px solid transparent',
                            padding: '8px 14px',
                            fontSize: '13.5px',
                            fontWeight: mainTab === 'identity' ? 600 : 500,
                            color: mainTab === 'identity' ? 'var(--primary)' : 'var(--text-muted)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            transition: 'all 0.15s ease',
                            marginBottom: '-2px'
                        }}
                    >
                        <Camera size={16} />
                        <span>Camera & Identity</span>
                        <span className="md-badge" style={{
                            fontSize: '11px',
                            padding: '2px 7px',
                            background: cameraStatusBadge.bg,
                            color: cameraStatusBadge.color
                        }}>
                            {cameraStatusBadge.short}
                        </span>
                    </button>
                </div>

                {/* Candidate Exam Submissions Section */}
                {mainTab === 'submission' && (
                    submissions.length > 0 ? (
                        <div className="alert-item" style={{ 
                            background: 'var(--bg-base)', 
                            border: '1.5px solid var(--primary)', 
                            borderRadius: '10px', 
                            padding: '16px 18px',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
                            marginBottom: '16px'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{ 
                                        background: 'var(--primary-soft)', 
                                        color: 'var(--primary)', 
                                        width: '36px', 
                                        height: '36px', 
                                        borderRadius: '8px', 
                                        display: 'flex', 
                                        alignItems: 'center', 
                                        justifyContent: 'center' 
                                    }}>
                                        <FileText size={20} />
                                    </div>
                                    <div>
                                        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}>
                                            Candidate Final Answer & Submission
                                        </h4>
                                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                            {submissions[0]?.uploadedAt ? `Submitted on ${new Date(submissions[0].uploadedAt).toLocaleDateString()} at ${new Date(submissions[0].uploadedAt).toLocaleTimeString()}` : 'Official submission recorded'}
                                        </div>
                                    </div>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    <span className="md-badge status-active" style={{ fontSize: '12px', padding: '4px 10px' }}>
                                        <CheckCircle size={13} />
                                        <span>Verified Submission</span>
                                    </span>
                                    {submissions[0]?.submissionType && (
                                        <span className="md-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', fontSize: '11px', textTransform: 'uppercase', padding: '4px 8px' }}>
                                            Format: {submissions[0].submissionType}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {submissions.map((sub, idx) => {
                                const isAuto = sub.autoSubmitted || (sub.answerText && sub.answerText.includes('[Auto-Submitted'));
                                const textWords = sub.answerText ? sub.answerText.trim().split(/\s+/).filter(Boolean).length : 0;
                                const textChars = sub.answerText ? sub.answerText.length : 0;

                                return (
                                    <div key={sub._id || idx} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                        {isAuto && (
                                            <div style={{ 
                                                background: '#fffbeb', 
                                                border: '1px solid #fef3c7', 
                                                color: '#92400e', 
                                                padding: '8px 12px', 
                                                borderRadius: '6px', 
                                                fontSize: '12.5px', 
                                                display: 'flex', 
                                                alignItems: 'center', 
                                                gap: '8px' 
                                            }}>
                                                <AlertTriangle size={15} style={{ color: '#d97706', flexShrink: 0 }} />
                                                <span><strong>Auto-Finalized on Time Expiry:</strong> Candidate exam was automatically submitted by timer.</span>
                                            </div>
                                        )}

                                        {/* 1. Typed Answer Script Viewer */}
                                        {sub.answerText && (
                                            <div style={{ 
                                                background: 'var(--bg-surface)', 
                                                border: '1px solid var(--border-color)', 
                                                borderRadius: '8px', 
                                                overflow: 'hidden' 
                                            }}>
                                                <div style={{ 
                                                    display: 'flex', 
                                                    alignItems: 'center', 
                                                    justifyContent: 'space-between', 
                                                    padding: '8px 14px', 
                                                    background: 'var(--bg-muted)', 
                                                    borderBottom: '1px solid var(--border-color)',
                                                    fontSize: '12.5px',
                                                    fontWeight: 600,
                                                    color: 'var(--text-main)'
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                        <FileCode size={15} style={{ color: 'var(--primary)' }} />
                                                        <span>Typed Response Script</span>
                                                        <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 400 }}>
                                                            ({textWords} words • {textChars} characters)
                                                        </span>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyAnswer(sub.answerText, sub._id || idx)}
                                                        className="md-btn md-btn-sm md-btn-outlined"
                                                        style={{ fontSize: '11px', padding: '3px 8px', gap: '4px', display: 'inline-flex', alignItems: 'center' }}
                                                    >
                                                        {copiedSubId === (sub._id || idx) ? (
                                                            <>
                                                                <CheckCheck size={12} style={{ color: 'var(--success)' }} />
                                                                <span style={{ color: 'var(--success)' }}>Copied!</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Copy size={12} />
                                                                <span>Copy Answer</span>
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                                <div style={{ 
                                                    padding: '14px 16px', 
                                                    whiteSpace: 'pre-wrap', 
                                                    fontFamily: 'inherit', 
                                                    fontSize: '13.5px', 
                                                    lineHeight: 1.65, 
                                                    color: 'var(--text-main)', 
                                                    maxHeight: '340px', 
                                                    overflowY: 'auto',
                                                    userSelect: 'text'
                                                }}>
                                                    {sub.answerText}
                                                </div>
                                            </div>
                                        )}

                                        {/* 1B. Whiteboard Diagram Card */}
                                        {sub.diagramPath && (
                                            <div style={{
                                                background: 'var(--bg-surface)',
                                                border: '1px solid var(--border-color)',
                                                borderRadius: '8px',
                                                padding: '12px 14px'
                                            }}>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', gap: '10px', flexWrap: 'wrap' }}>
                                                    <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-main)' }}>
                                                        Submitted Diagram Whiteboard
                                                    </div>
                                                    <a
                                                        href={assetUrl(sub.diagramPath.startsWith('http') ? sub.diagramPath : `${API_BASE_URL}${sub.diagramPath}`)}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="md-btn md-btn-sm md-btn-outlined"
                                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', textDecoration: 'none' }}
                                                    >
                                                        <ExternalLink size={13} />
                                                        <span>Open Full Size</span>
                                                    </a>
                                                </div>
                                                <div style={{ background: '#FFFFFF', borderRadius: '6px', border: '1px solid var(--border-color)', padding: '8px', textAlign: 'center' }}>
                                                    <img
                                                        src={assetUrl(sub.diagramPath.startsWith('http') ? sub.diagramPath : `${API_BASE_URL}${sub.diagramPath}`)}
                                                        alt="Candidate Whiteboard Diagram"
                                                        style={{ maxWidth: '100%', maxHeight: '340px', objectFit: 'contain', display: 'block', margin: '0 auto', borderRadius: '4px' }}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {/* 2. Attached File Card */}
                                        {(sub.filePath || sub.filename) && (
                                            <div style={{ 
                                                display: 'flex', 
                                                alignItems: 'center', 
                                                justifyContent: 'space-between', 
                                                background: 'var(--bg-surface)', 
                                                border: '1px solid var(--border-color)', 
                                                borderRadius: '8px', 
                                                padding: '12px 16px',
                                                flexWrap: 'wrap',
                                                gap: '10px'
                                            }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <div style={{ 
                                                        background: 'var(--primary-soft)', 
                                                        color: 'var(--primary)', 
                                                        width: '34px', 
                                                        height: '34px', 
                                                        borderRadius: '6px', 
                                                        display: 'flex', 
                                                        alignItems: 'center', 
                                                        justifyContent: 'center',
                                                        fontSize: '16px'
                                                    }}>
                                                        <FileText size={17} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--text-main)' }}>
                                                            {sub.filename || 'Candidate Solution Document'}
                                                        </div>
                                                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                            {sub.fileSize ? `${(sub.fileSize / 1024).toFixed(1)} KB` : 'Uploaded Attachment'} • Attached during exam
                                                        </div>
                                                    </div>
                                                </div>

                                                {sub.filePath && (
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <button 
                                                            type="button"
                                                            onClick={() => handlePreviewFile(sub)}
                                                            className="md-btn md-btn-sm md-btn-outlined"
                                                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px' }}
                                                        >
                                                            <ExternalLink size={13} />
                                                            <span>Preview</span>
                                                        </button>
                                                        <button 
                                                            type="button"
                                                            onClick={() => handleDownloadFile(sub)}
                                                            disabled={downloadingSubId === (sub._id || sub.sessionId)}
                                                            className="md-btn md-btn-sm md-btn-primary"
                                                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px' }}
                                                        >
                                                            <Download size={13} />
                                                            <span>{downloadingSubId === (sub._id || sub.sessionId) ? 'Downloading...' : 'Download Solution File'}</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="md-empty-card" style={{ padding: '36px 20px', textAlign: 'center', background: 'var(--bg-base)', borderRadius: '10px', border: '1px dashed var(--border-color)', margin: '10px 0 16px' }}>
                            <FileText size={36} style={{ color: 'var(--text-muted)', margin: '0 auto 10px', display: 'block' }} />
                            <h4 style={{ margin: '0 0 6px 0', fontSize: '15px', color: 'var(--text-main)' }}>No Submission Recorded</h4>
                            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                                Candidate has not uploaded any solution files or submitted typed responses yet.
                            </p>
                        </div>
                    )
                )}

                {/* TAB 2: Evidence Timeline & Incidents */}
                {mainTab === 'evidence' && (
                    <>
                        {/* Categorized Filter & Accordion Toolbar */}
                        <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--bg-base)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '8px',
                    padding: '8px 12px',
                    flexWrap: 'wrap',
                    gap: '8px'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Filter size={15} style={{ color: 'var(--text-muted)' }} />
                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
                            Evidence Timeline ({activeViolations.length} Active Incidents)
                        </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <button type="button" className="md-btn md-btn-sm md-btn-outlined" onClick={fetchHistory} disabled={loading} title="Refresh evidence, including late arrivals">
                            <RefreshCw size={13} /> Refresh
                        </button>
                        {/* Group By Category Toggle */}
                        <button
                            type="button"
                            onClick={() => setGroupByCategory(!groupByCategory)}
                            className={`md-btn md-btn-sm ${groupByCategory ? 'md-btn-primary' : 'md-btn-outlined'}`}
                            style={{ fontSize: '11.5px', padding: '3px 8px' }}
                            title="Group repeated evidence by category dropdowns (e.g. Mobile, Head Turn) so you are not overwhelmed"
                        >
                            <Layers size={13} />
                            <span>{groupByCategory ? 'Group by Category: ON' : 'Category Accordions: OFF'}</span>
                        </button>

                        {/* Category Filter Pills */}
                        <div className="sub-tabs">
                            <button
                                className={`sub-tab-btn ${categoryFilter === 'all' ? 'active' : ''}`}
                                onClick={() => setCategoryFilter('all')}
                            >
                                All ({activeViolations.length})
                            </button>
                            <button
                                className={`sub-tab-btn ${categoryFilter === 'voice' ? 'active' : ''}`}
                                onClick={() => setCategoryFilter('voice')}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                                <Mic size={12} />
                                <span>Voice</span>
                            </button>
                            <button
                                className={`sub-tab-btn ${categoryFilter === 'objects' ? 'active' : ''}`}
                                onClick={() => setCategoryFilter('objects')}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                                <Smartphone size={12} />
                                <span>Mobile/Object</span>
                            </button>
                            <button
                                className={`sub-tab-btn ${categoryFilter === 'head' ? 'active' : ''}`}
                                onClick={() => setCategoryFilter('head')}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                                <User size={12} />
                                <span>Head Turn</span>
                            </button>
                            <button
                                className={`sub-tab-btn ${categoryFilter === 'people' ? 'active' : ''}`}
                                onClick={() => setCategoryFilter('people')}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                                <Users size={12} />
                                <span>2nd Person</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Main Evidence Content */}
                {filteredActiveViolations.length === 0 ? (
                    <div className="md-empty-card" style={{ border: 'none', background: 'transparent', padding: '30px 20px' }}>
                        <CheckCircle size={36} style={{ color: 'var(--success)', marginBottom: '8px' }} />
                        <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-main)' }}>No Active Violations Found</h4>
                        <p style={{ margin: '4px 0 0 0', color: 'var(--text-muted)', fontSize: '12.5px' }}>
                            {dismissedViolations.length > 0 
                                ? `${dismissedViolations.length} alert(s) were dismissed as false positives.` 
                                : 'This candidate has maintained clean monitoring status.'}
                        </p>
                    </div>
                ) : groupByCategory ? (
                    /* Categorized Accordion Dropdowns (Mobile vs Mobile, Head vs Head) */
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {categorizedBundles.map(bundle => {
                            // Default all expanded or let user toggle
                            const isExpanded = !expandedCategoryKeys.has(bundle.key); // Default OPEN
                            const snapshots = bundle.items.filter(i => Boolean(i.screenshotPath));

                            return (
                                <div 
                                    key={bundle.key}
                                    className="md-card"
                                    style={{
                                        border: `1px solid ${bundle.maxSeverity >= 4 ? 'var(--danger-soft)' : 'var(--border-color)'}`,
                                        borderLeft: `5px solid ${bundle.color}`,
                                        padding: 0,
                                        overflow: 'hidden',
                                        background: 'var(--bg-surface)'
                                    }}
                                >
                                    {/* Accordion Category Header */}
                                    <div 
                                        onClick={() => toggleCategoryExpand(bundle.key)}
                                        style={{
                                            padding: '12px 16px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            cursor: 'pointer',
                                            background: bundle.badgeBg,
                                            borderBottom: isExpanded ? '1px solid var(--border-color)' : 'none',
                                            userSelect: 'none'
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: bundle.color }}>
                                                {bundle.Icon ? <bundle.Icon size={17} /> : <AlertTriangle size={17} />}
                                            </span>
                                            <div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <span style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--text-main)' }}>
                                                        {bundle.label}
                                                    </span>
                                                    <span style={{
                                                        fontSize: '11px',
                                                        fontWeight: 700,
                                                        color: bundle.color,
                                                        background: 'var(--bg-surface)',
                                                        padding: '2px 8px',
                                                        borderRadius: '10px',
                                                        border: `1px solid ${bundle.color}`
                                                    }}>
                                                        {bundle.items.length} Incident{bundle.items.length > 1 ? 's' : ''}
                                                    </span>
                                                    {bundle.unreviewedCount > 0 && (
                                                        <span className="md-badge status-draft" style={{ fontSize: '10px' }}>
                                                            {bundle.unreviewedCount} Needs Review
                                                        </span>
                                                    )}
                                                    {bundle.latePendingCount > 0 && (
                                                        <span style={{
                                                            fontSize: '10.5px',
                                                            fontWeight: 700,
                                                            color: '#ffffff',
                                                            background: 'var(--warning)',
                                                            padding: '2px 8px',
                                                            borderRadius: '10px'
                                                        }}>
                                                            {bundle.latePendingCount} Late Arrival
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                    Latest: {new Date(bundle.latestTimestamp).toLocaleTimeString()} &bull; Severity: {bundle.maxSeverity} &bull; {snapshots.length} Snapshots
                                                </div>
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--primary)' }}>
                                                {isExpanded ? 'Collapse Category' : `Expand (${bundle.items.length})`}
                                            </span>
                                            {isExpanded ? <ChevronUp size={16} color="var(--primary)" /> : <ChevronDown size={16} color="var(--primary)" />}
                                        </div>
                                    </div>

                                    {/* Accordion Body: Evidence Snapshots & Decisions */}
                                    {isExpanded && (
                                        <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '12px', background: 'var(--bg-base)' }}>
                                            {bundle.items.map((v, vIdx) => {
                                                const isReviewed = Boolean(v.reviewed);
                                                const decision = v.decision || 'pending';
                                                const imageSrc = v.screenshotPath 
                                                    ? (v.screenshotPath.startsWith('http://') || v.screenshotPath.startsWith('https://')
                                                        ? v.screenshotPath
                                                        : `${API_BASE_URL.replace(/\/$/, '')}/${v.screenshotPath.replace(/^\//, '')}`)
                                                    : null;

                                                const isLatePending = Boolean(v.receivedLate && decision !== 'confirmed' && decision !== 'dismissed');
                                                return (
                                                    <div 
                                                        key={v._id || vIdx}
                                                        style={{
                                                            background: isLatePending ? 'var(--warning-soft)' : isReviewed ? 'var(--bg-base)' : 'var(--bg-surface)',
                                                            border: isLatePending ? '1.5px solid var(--warning)' : isReviewed ? '1px solid var(--border-color)' : '1px solid var(--primary)',
                                                            borderLeft: isLatePending ? '5px solid var(--warning)' : undefined,
                                                            borderRadius: '6px',
                                                            padding: '10px 14px'
                                                        }}
                                                    >
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                                <span style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--text-main)' }}>
                                                                    #{vIdx + 1} &bull; {formatType(v.type, v.details)} · {violationSourceLabel(v.source)}
                                                                </span>
                                                                {v.receivedLate && (
                                                                    <span style={{
                                                                        fontSize: '10px',
                                                                        fontWeight: 800,
                                                                        textTransform: 'uppercase',
                                                                        letterSpacing: '0.04em',
                                                                        color: '#ffffff',
                                                                        background: 'var(--warning)',
                                                                        padding: '2px 7px',
                                                                        borderRadius: '4px'
                                                                    }}>
                                                                        Late Arrival
                                                                    </span>
                                                                )}
                                                                <span className="md-badge" style={{ fontSize: '10.5px' }}>
                                                                    Sev {v.severity}
                                                                </span>
                                                                {v.details?.confidence && (
                                                                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                                        ({Math.round(v.details.confidence * 100)}% conf)
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                                                                    {new Date(v.timestamp).toLocaleTimeString()}
                                                                </span>
                                                                {isReviewed ? (
                                                                    <span className={`md-badge ${decision === 'confirmed' ? 'status-active' : 'status-completed'}`} style={{ fontSize: '10.5px' }}>
                                                                        {decision === 'confirmed' ? <CheckCircle size={11} /> : <XCircle size={11} />}
                                                                        <span style={{ textTransform: 'capitalize' }}>{decision}</span>
                                                                    </span>
                                                                ) : (
                                                                    <span className="md-badge status-draft" style={{ fontSize: '10.5px' }}>
                                                                        Needs Review
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {v.receivedLate && (
                                                            <p style={{ color: 'var(--warning)', fontSize: '12px', margin: '6px 0' }}>
                                                                Received after session ended{v.receivedAt ? ` · Received ${new Date(v.receivedAt).toLocaleString()}` : ''}. Captured {new Date(v.timestamp).toLocaleString()}.
                                                                {decision === 'pending' && ' Excluded from risk score until confirmed.'}
                                                            </p>
                                                        )}

                                                        {v.details?.reason && (
                                                            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                                                                Detail: {v.details.reason}
                                                            </div>
                                                        )}

                                                        {/* Audio Evidence Clip Player */}
                                                        {(v.audioPath || v.details?.audioPath) && (
                                                            <div 
                                                                style={{ 
                                                                    marginTop: '8px', 
                                                                    marginBottom: '8px', 
                                                                    padding: '10px 12px', 
                                                                    borderRadius: '8px', 
                                                                    background: 'rgba(13, 148, 136, 0.08)', 
                                                                    border: '1px solid rgba(13, 148, 136, 0.3)',
                                                                    display: 'flex',
                                                                    flexDirection: 'column',
                                                                    gap: '6px'
                                                                }}
                                                            >
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: '#0d9488' }}>
                                                                        <Volume2 size={15} />
                                                                        <span>Recorded Voice Audio Clip</span>
                                                                    </div>
                                                                    {v.details?.similarity_score !== undefined && (
                                                                        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                                            Match: {Math.round(v.details.similarity_score * 100)}%
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <AudioEvidence
                                                                    controls 
                                                                    src={assetUrl(v.audioPath || v.details.audioPath)} 
                                                                    style={{ width: '100%', height: '36px', outline: 'none' }}
                                                                />
                                                            </div>
                                                        )}

                                                        {imageSrc && (
                                                            <div 
                                                                style={{ 
                                                                    marginTop: '6px', 
                                                                    marginBottom: '8px', 
                                                                    borderRadius: '6px', 
                                                                    overflow: 'hidden', 
                                                                    border: '1px solid var(--border-color)', 
                                                                    background: '#000',
                                                                    position: 'relative',
                                                                    cursor: 'pointer',
                                                                    maxHeight: '220px'
                                                                }}
                                                                onClick={() => setModalImageSrc(assetUrl(imageSrc))}
                                                                title="Click to zoom full screenshot"
                                                            >
                                                                <img 
                                                                    src={assetUrl(imageSrc)} 
                                                                    alt="Violation Evidence" 
                                                                    style={{ width: '100%', maxHeight: '220px', objectFit: 'contain', display: 'block' }} 
                                                                />
                                                                <span style={{
                                                                    position: 'absolute',
                                                                    bottom: 6,
                                                                    right: 6,
                                                                    background: 'rgba(0,0,0,0.7)',
                                                                    color: 'var(--text-on-color)',
                                                                    padding: '2px 6px',
                                                                    borderRadius: '4px',
                                                                    fontSize: '11px',
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '3px'
                                                                }}>
                                                                    <Maximize2 size={11} /> Click to Enlarge
                                                                </span>
                                                            </div>
                                                        )}

                                                        {/* Inline Review Decision Controls */}
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid var(--bg-muted)', paddingTop: '6px' }}>
                                                            <button 
                                                                className="md-btn md-btn-sm" 
                                                                style={{ background: decision === 'confirmed' ? 'var(--success-soft)' : 'var(--bg-muted)', color: decision === 'confirmed' ? 'var(--success)' : 'var(--text-muted)', border: '1px solid var(--border-color)', fontSize: '11.5px', padding: '3px 8px' }}
                                                                onClick={() => handleReviewAction(v._id, 'confirmed')}
                                                            >
                                                                <Check size={12} />
                                                                <span>Confirm</span>
                                                            </button>
                                                            <button 
                                                                className="md-btn md-btn-sm" 
                                                                style={{ background: 'var(--bg-surface)', color: 'var(--danger)', border: '1px solid var(--danger-soft)', fontSize: '11.5px', padding: '3px 8px' }}
                                                                onClick={() => handleReviewAction(v._id, 'dismissed')}
                                                            >
                                                                <X size={12} />
                                                                <span>Dismiss</span>
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    /* Flat Chronological Timeline */
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {filteredActiveViolations.map(v => {
                            const isReviewed = Boolean(v.reviewed);
                            const decision = v.decision || 'pending';
                            const imageSrc = v.screenshotPath 
                                ? (v.screenshotPath.startsWith('http://') || v.screenshotPath.startsWith('https://')
                                    ? v.screenshotPath
                                    : `${API_BASE_URL.replace(/\/$/, '')}/${v.screenshotPath.replace(/^\//, '')}`)
                                : null;

                            return (
                                <div 
                                    key={v._id} 
                                    className={`alert-item alert-severity-${v.severity}`}
                                    style={{
                                        background: isReviewed ? 'var(--bg-base)' : 'var(--bg-surface)',
                                        border: isReviewed ? '1px solid var(--border-color)' : '1px solid var(--primary)'
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                        <div>
                                            <span style={{ fontWeight: 600, fontSize: '14.5px', color: 'var(--text-main)' }}>
                                                {formatType(v.type, v.details)} · {violationSourceLabel(v.source)}
                                            </span>
                                            <span className="md-badge" style={{ fontSize: '11px', background: 'var(--bg-muted)', marginLeft: '8px' }}>
                                                Severity {v.severity}
                                            </span>
                                        </div>
                                        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                            {new Date(v.timestamp).toLocaleTimeString()}
                                        </span>
                                    </div>

                                    {(v.audioPath || v.details?.audioPath) && (
                                        <div 
                                            style={{ 
                                                marginTop: '8px', 
                                                marginBottom: '8px', 
                                                padding: '10px 12px', 
                                                borderRadius: '8px', 
                                                background: 'rgba(13, 148, 136, 0.08)', 
                                                border: '1px solid rgba(13, 148, 136, 0.3)',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '6px'
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: '#0d9488' }}>
                                                    <Volume2 size={15} />
                                                    <span>Recorded Voice Audio Clip</span>
                                                </div>
                                                {v.details?.similarity_score !== undefined && (
                                                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                        Match: {Math.round(v.details.similarity_score * 100)}%
                                                    </span>
                                                )}
                                            </div>
                                            <AudioEvidence
                                                controls 
                                                src={assetUrl(v.audioPath || v.details.audioPath)} 
                                                style={{ width: '100%', height: '36px', outline: 'none' }}
                                            />
                                        </div>
                                    )}

                                    {imageSrc && (
                                        <div 
                                            style={{ marginTop: '8px', marginBottom: '10px', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)', background: '#000', cursor: 'pointer' }}
                                            onClick={() => setModalImageSrc(assetUrl(imageSrc))}
                                        >
                                            <img 
                                                src={assetUrl(imageSrc)} 
                                                alt="Evidence Snapshot" 
                                                style={{ width: '100%', maxHeight: '280px', objectFit: 'contain', display: 'block' }} 
                                            />
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                                        <button 
                                            className="md-btn md-btn-sm" 
                                            style={{ background: decision === 'confirmed' ? 'var(--success-soft)' : 'var(--bg-muted)', color: decision === 'confirmed' ? 'var(--success)' : 'var(--text-muted)', border: '1px solid var(--border-color)' }}
                                            onClick={() => handleReviewAction(v._id, 'confirmed')}
                                        >
                                            <Check size={14} />
                                            <span>Confirm</span>
                                        </button>
                                        <button 
                                            className="md-btn md-btn-sm" 
                                            style={{ background: 'var(--bg-surface)', color: 'var(--danger)', border: '1px solid var(--danger-soft)' }}
                                            onClick={() => handleReviewAction(v._id, 'dismissed')}
                                        >
                                            <X size={14} />
                                            <span>Dismiss</span>
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Dismissed / False Positive Audit Logs */}
                {dismissedViolations.length > 0 && (
                    <div style={{ marginTop: '16px', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
                        <button 
                            type="button"
                            className="md-btn md-btn-sm md-btn-text"
                            onClick={() => setShowDismissedLogs(!showDismissedLogs)}
                            style={{ color: 'var(--text-muted)', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 8px', cursor: 'pointer' }}
                        >
                            <Clock size={13} />
                            <span>{showDismissedLogs ? 'Hide' : 'View'} Dismissed Logs ({dismissedViolations.length})</span>
                        </button>

                        {showDismissedLogs && (
                            <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {dismissedViolations.map(dv => (
                                    <div key={dv._id} style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-color)', borderRadius: '6px', padding: '8px 12px', fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div>
                                            <strong>{formatType(dv.type, dv.details)}</strong> (Severity {dv.severity}) • {new Date(dv.timestamp).toLocaleTimeString()}
                                        </div>
                                        <span className="md-badge" style={{ background: 'var(--bg-muted)', color: 'var(--text-muted)', fontSize: '10px' }}>
                                            Dismissed
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
                    </>
                )}

                {/* TAB 3: Pre-Exam Camera & Identity Verification */}
                {mainTab === 'identity' && (
                    <div className="alert-item" style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        padding: '18px 20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '16px',
                        marginBottom: '16px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{ background: 'var(--primary-soft)', color: 'var(--primary)', width: '36px', height: '36px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <Camera size={20} />
                                </div>
                                <div>
                                    <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}>
                                        Candidate Pre-Exam Identity Verification
                                    </h4>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                        Live camera snapshot captured during the self-check verification stage.
                                    </div>
                                </div>
                            </div>
                            <span className="md-badge" style={{
                                background: cameraStatusBadge.cardBg,
                                color: cameraStatusBadge.cardColor,
                                fontSize: '12px',
                                padding: '4px 10px'
                            }}>
                                {cameraStatusBadge.full}
                            </span>
                        </div>

                        <div className={cameraPhotoUrl ? 'identity-verification-grid has-photo' : 'identity-verification-grid'}>
                            {cameraPhotoUrl ? (
                                <div 
                                    style={{
                                        borderRadius: '8px',
                                        overflow: 'hidden',
                                        border: '1px solid var(--border-color)',
                                        background: '#000',
                                        cursor: 'pointer',
                                        position: 'relative'
                                    }}
                                    onClick={() => setModalImageSrc(cameraPhotoUrl)}
                                    title="Click to enlarge verification photo"
                                >
                                    <img 
                                        src={cameraPhotoUrl} 
                                        alt="Candidate Verification Photo" 
                                        style={{ width: '100%', maxHeight: '220px', objectFit: 'contain', display: 'block' }}
                                    />
                                    <div style={{
                                        position: 'absolute',
                                        bottom: '8px',
                                        right: '8px',
                                        background: 'rgba(0,0,0,0.65)',
                                        color: '#fff',
                                        borderRadius: '4px',
                                        padding: '3px 6px',
                                        fontSize: '11px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                    }}>
                                        <Maximize2 size={12} />
                                        <span>Enlarge</span>
                                    </div>
                                </div>
                            ) : (
                                <div style={{
                                    padding: '28px 20px',
                                    background: 'var(--bg-base)',
                                    borderRadius: '8px',
                                    border: '1px dashed var(--border-color)',
                                    textAlign: 'center',
                                    color: 'var(--text-muted)',
                                    fontSize: '13px'
                                }}>
                                    No pre-exam verification snapshot was recorded for this session.
                                </div>
                            )}

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <div style={{ background: 'var(--bg-base)', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Candidate Name</div>
                                    <div style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--text-main)', marginTop: '2px' }}>{studentDisplayName}</div>
                                </div>

                                <div style={{ background: 'var(--bg-base)', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Roll Number / ID</div>
                                    <div style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--text-main)', marginTop: '2px' }}>{sessionData?.rollNumber || sessionData?.studentId || 'N/A'}</div>
                                </div>

                                <div style={{ background: 'var(--bg-base)', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Exam ID</div>
                                    <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-main)', marginTop: '2px' }}>{sessionData?.examId || 'N/A'}</div>
                                </div>

                                <div style={{ background: 'var(--bg-base)', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Session ID</div>
                                    <div style={{ fontSize: '12px', fontFamily: 'monospace', color: 'var(--text-muted)', marginTop: '2px' }}>{sessionId}</div>
                                </div>

                                {/* Examiner Identity Verification Action Controls */}
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                                    <button
                                        type="button"
                                        disabled={cameraActionLoading || !cameraPhotoUrl || cameraStatus === 'verified'}
                                        onClick={() => handleCameraVerificationAction('verified')}
                                        className="pill-btn"
                                        style={{
                                            padding: '7px 14px',
                                            fontSize: '12.5px',
                                            background: cameraStatus === 'verified' ? 'var(--success-soft)' : 'var(--success)',
                                            color: cameraStatus === 'verified' ? 'var(--success)' : '#ffffff',
                                            border: '1px solid var(--success)',
                                            opacity: (cameraActionLoading || !cameraPhotoUrl) ? 0.55 : 1
                                        }}
                                    >
                                        <CheckCircle size={14} />
                                        <span>{cameraStatus === 'verified' ? 'Approved' : 'Approve Identity'}</span>
                                    </button>

                                    <button
                                        type="button"
                                        disabled={cameraActionLoading || isTerminated || sessionData?.status === 'completed'}
                                        onClick={handleRequestFreshPhoto}
                                        className="frosted-secondary-btn pill-btn"
                                        style={{
                                            padding: '7px 14px',
                                            fontSize: '12.5px',
                                            opacity: (cameraActionLoading || isTerminated || sessionData?.status === 'completed') ? 0.55 : 1
                                        }}
                                    >
                                        <RefreshCw size={13} className={cameraActionLoading ? 'spin' : ''} />
                                        <span>Request Fresh Photo</span>
                                    </button>

                                    <button
                                        type="button"
                                        disabled={cameraActionLoading || !cameraPhotoUrl || cameraStatus === 'flagged' || cameraStatus === 'rejected'}
                                        onClick={() => handleCameraVerificationAction('flagged', 'Identity mismatch flagged by examiner')}
                                        className="pill-btn"
                                        style={{
                                            padding: '7px 14px',
                                            fontSize: '12.5px',
                                            background: 'var(--danger-soft)',
                                            color: 'var(--danger)',
                                            border: '1px solid rgba(244, 63, 94, 0.35)',
                                            opacity: (cameraActionLoading || !cameraPhotoUrl) ? 0.55 : 1
                                        }}
                                    >
                                        <XCircle size={14} />
                                        <span>{(cameraStatus === 'flagged' || cameraStatus === 'rejected') ? 'Flagged' : 'Flag Mismatch'}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Secondary Desk Camera Baseline & On-Demand Desk Check */}
                {mainTab === 'identity' && showSideCameraCard && (
                    <div className="alert-item" style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        padding: '18px 20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '16px',
                        marginBottom: '16px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{ background: 'var(--primary-soft)', color: 'var(--primary)', width: '36px', height: '36px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <Smartphone size={20} />
                                </div>
                                <div>
                                    <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}>
                                        Secondary Desk Camera Baseline
                                    </h4>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                        Clean desk reference frame captured from the paired side-angle phone camera.
                                    </div>
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                {sideCamFixedStand && (
                                    <span
                                        className="md-badge"
                                        title="Device orientation sensor unavailable on this phone; movement checks rely on visual drift and periodic AI desk checks."
                                        style={{ background: 'var(--warning-soft)', color: 'var(--warning)', fontSize: '11.5px', padding: '4px 9px' }}
                                    >
                                        Fixed Stand Mode
                                    </span>
                                )}
                                <span className="md-badge" style={{
                                    background: sideCamStatus === 'verified' ? 'var(--success-soft)' : sideCamStatus === 'lost' ? 'var(--danger-soft)' : 'var(--bg-muted)',
                                    color: sideCamStatus === 'verified' ? 'var(--success)' : sideCamStatus === 'lost' ? 'var(--danger)' : 'var(--text-muted)',
                                    fontSize: '12px',
                                    padding: '4px 10px',
                                    textTransform: 'capitalize'
                                }}>
                                    {sideCamStatus.replace('_', ' ')}
                                </span>
                            </div>
                        </div>

                        <div className={sideCamRefPhotoUrl ? 'identity-verification-grid has-photo' : 'identity-verification-grid'}>
                            {sideCamRefPhotoUrl ? (
                                <div
                                    style={{
                                        borderRadius: '8px',
                                        overflow: 'hidden',
                                        border: '1px solid var(--border-color)',
                                        background: '#000',
                                        cursor: 'pointer',
                                        position: 'relative'
                                    }}
                                    onClick={() => setModalImageSrc(sideCamRefPhotoUrl)}
                                    title="Click to enlarge desk baseline photo"
                                >
                                    <img
                                        src={sideCamRefPhotoUrl}
                                        alt="Secondary Camera Clean Desk Baseline"
                                        style={{ width: '100%', maxHeight: '220px', objectFit: 'contain', display: 'block' }}
                                    />
                                    <div style={{
                                        position: 'absolute',
                                        bottom: '8px',
                                        right: '8px',
                                        background: 'rgba(0,0,0,0.65)',
                                        color: '#fff',
                                        borderRadius: '4px',
                                        padding: '3px 6px',
                                        fontSize: '11px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                    }}>
                                        <Maximize2 size={12} />
                                        <span>Enlarge</span>
                                    </div>
                                </div>
                            ) : (
                                <div style={{
                                    padding: '28px 20px',
                                    background: 'var(--bg-base)',
                                    borderRadius: '8px',
                                    border: '1px dashed var(--border-color)',
                                    textAlign: 'center',
                                    color: 'var(--text-muted)',
                                    fontSize: '13px'
                                }}>
                                    No side-camera desk reference photo captured yet. A baseline is automatically saved once placement is verified.
                                </div>
                            )}

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <div style={{ background: 'var(--bg-base)', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Last Desk Capture</div>
                                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-main)', marginTop: '2px' }}>
                                        {sideCamRefPhotoAt ? new Date(sideCamRefPhotoAt).toLocaleString() : 'Not captured yet'}
                                    </div>
                                </div>

                                <div style={{ background: 'var(--bg-base)', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Active Desk AI Checks</div>
                                    <div style={{ fontSize: '12.5px', color: 'var(--text-main)', marginTop: '4px', lineHeight: 1.5 }}>
                                        Monitors every ~3s on-device for extra phones, books/notes, second monitors, extra people, candidate absence, camera movement, and lens obstruction.
                                    </div>
                                </div>

                                {sideCamFixedStand && (
                                    <div style={{ background: 'var(--warning-soft)', padding: '10px 12px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.35)', fontSize: '12px', color: 'var(--warning)' }}>
                                        <strong>Fixed Stand Mode:</strong> This phone did not expose a motion/tilt sensor, so camera movement uses visual drift checks instead of gyroscope readings.
                                    </div>
                                )}

                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                                    <button
                                        type="button"
                                        disabled={sideSnapshotLoading || isTerminated || sessionData?.status === 'completed' || (sideCamStatus !== 'verified' && sideCamStatus !== 'paired')}
                                        onClick={handleRequestDeskSnapshot}
                                        className="frosted-secondary-btn pill-btn"
                                        style={{
                                            padding: '7px 14px',
                                            fontSize: '12.5px',
                                            opacity: (sideSnapshotLoading || isTerminated || sessionData?.status === 'completed' || (sideCamStatus !== 'verified' && sideCamStatus !== 'paired')) ? 0.55 : 1
                                        }}
                                    >
                                        <Camera size={14} className={sideSnapshotLoading ? 'spin' : ''} />
                                        <span>{sideSnapshotLoading ? 'Requesting…' : 'Capture Desk Check'}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* High-Resolution Modal Screenshot Preview */}
            {modalImageSrc && (
                <ModalPortal>
                <div 
                    className="modal-backdrop" 
                    onClick={() => setModalImageSrc(null)}
                    style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.85)' }}
                >
                    <div 
                        className="md-card" 
                        onClick={(e) => e.stopPropagation()} 
                        style={{ maxWidth: '90vw', maxHeight: '90vh', padding: '12px', background: '#121317', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.08)' }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', color: 'var(--text-on-color)' }}>
                            <span style={{ fontSize: '13px', fontWeight: 500 }}>High-Resolution Evidence Snapshot</span>
                            <button 
                                onClick={() => setModalImageSrc(null)}
                                style={{ background: 'none', border: 'none', color: 'var(--text-on-color)', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={20} />
                            </button>
                        </div>
                        <img 
                            src={modalImageSrc} 
                            alt="Zoom Evidence" 
                            style={{ maxWidth: '86vw', maxHeight: '78vh', objectFit: 'contain', display: 'block', borderRadius: '4px' }} 
                        />
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* Send Warning Modal */}
            {showWarnModal && (
                <ModalPortal>
                <div className="md-modal-overlay" onClick={() => !actionSubmitting && setShowWarnModal(false)}>
                    <div className="md-modal-card" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
                        <div className="md-modal-header">
                            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary)' }}>
                                <MessageSquare size={18} /> Send Warning to Candidate
                            </h3>
                            <button className="md-icon-btn" onClick={() => setShowWarnModal(false)}>
                                <X size={20} />
                            </button>
                        </div>

                        {warnSuccess ? (
                            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--success)' }}>
                                <CheckCircle size={36} style={{ marginBottom: '8px' }} />
                                <div style={{ fontSize: '15px', fontWeight: 600 }}>Warning Sent to Candidate App!</div>
                            </div>
                        ) : (
                            <form onSubmit={handleSendWarning}>
                                <div className="md-form-group">
                                    <label>Select Template or Type Custom Message *</label>
                                    <select 
                                        className="md-select" 
                                        style={{ marginBottom: '8px' }}
                                        onChange={(e) => setWarnMessage(e.target.value)}
                                        defaultValue="Please remain facing the camera directly at all times."
                                    >
                                        <option value="Please remain facing the camera directly at all times.">Please remain facing camera</option>
                                        <option value="Suspicious head movement detected. Focus on your exam screen.">Suspicious movement detected</option>
                                        <option value="Unauthorized object detected in view. Remove it immediately.">Unauthorized object detected</option>
                                        <option value="Second person detected in your room. Ensure you are alone.">Second person detected</option>
                                        <option value="Your exam environment is too dark. Improve lighting immediately.">Camera feed too dark</option>
                                    </select>
                                    <textarea
                                        className="md-input"
                                        rows="3"
                                        value={warnMessage}
                                        onChange={(e) => setWarnMessage(e.target.value)}
                                        placeholder="Type custom warning message..."
                                        required
                                        style={{ width: '100%', resize: 'vertical' }}
                                    />
                                </div>
                                <div className="md-modal-actions">
                                    <button 
                                        type="button" 
                                        className="md-btn md-btn-outlined" 
                                        onClick={() => setShowWarnModal(false)}
                                        disabled={actionSubmitting}
                                    >
                                        Cancel
                                    </button>
                                    <button 
                                        type="submit" 
                                        className="md-btn md-btn-primary"
                                        disabled={actionSubmitting || !warnMessage.trim()}
                                    >
                                        {actionSubmitting ? 'Sending...' : 'Send Warning Toast'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* Terminate Candidate Modal */}
            {showTerminateModal && (
                <ModalPortal>
                <div className="md-modal-overlay" onClick={() => !actionSubmitting && setShowTerminateModal(false)}>
                    <div className="md-modal-card" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
                        <div className="md-modal-header">
                            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--danger)' }}>
                                <AlertOctagon size={18} /> Terminate Candidate Session
                            </h3>
                            <button className="md-icon-btn" onClick={() => setShowTerminateModal(false)}>
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleTerminate}>
                            <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: '0 0 16px 0' }}>
                                Are you sure you want to terminate <strong>{studentDisplayName}</strong>'s exam session? The candidate app will be immediately locked out.
                            </p>
                            <div className="md-form-group">
                                <label>Termination Reason / Violation Evidence *</label>
                                <textarea
                                    className="md-input"
                                    rows="3"
                                    value={terminateReason}
                                    onChange={(e) => setTerminateReason(e.target.value)}
                                    placeholder="e.g. Repeated unauthorized phone usage confirmed on camera."
                                    required
                                    style={{ width: '100%', resize: 'vertical' }}
                                />
                            </div>
                            <div className="md-modal-actions">
                                <button 
                                    type="button" 
                                    className="md-btn md-btn-outlined" 
                                    onClick={() => setShowTerminateModal(false)}
                                    disabled={actionSubmitting}
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit" 
                                    className="md-btn"
                                    style={{ background: 'var(--danger-bg)', color: 'var(--text-on-color)' }}
                                    disabled={actionSubmitting || !terminateReason.trim()}
                                >
                                    {actionSubmitting ? 'Terminating...' : 'Confirm Termination'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* Submission File Preview Modal */}
            {previewModal && previewModal.open && (
                <ModalPortal>
                <div className="md-modal-overlay" style={{ zIndex: 2150 }} onClick={() => setPreviewModal(null)}>
                    <div className="md-modal-card" style={{ maxWidth: previewModal.type === 'code' ? '860px' : previewModal.type === 'pdf' ? '920px' : '620px', width: '92vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
                        <div className="md-modal-header" style={{ paddingBottom: '12px', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                <div style={{
                                    background: 'var(--primary-soft)',
                                    color: 'var(--primary)',
                                    padding: '6px',
                                    borderRadius: '6px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    {previewModal.type === 'code' ? <FileCode size={18} /> : <FileText size={18} />}
                                </div>
                                <div style={{ minWidth: 0 }}>
                                    <h3 style={{ margin: 0, fontSize: '15px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {previewModal.filename}
                                    </h3>
                                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                        {previewModal.size ? `${(previewModal.size / 1024).toFixed(1)} KB • ` : ''}
                                        {previewModal.type === 'code' ? 'Source Code / Text Document' : previewModal.type === 'pdf' ? 'PDF Document' : 'Submitted Exam Solution'}
                                    </div>
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {previewModal.type === 'code' && previewModal.content && (
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            navigator.clipboard.writeText(previewModal.content);
                                            setCopiedModalContent(true);
                                            setTimeout(() => setCopiedModalContent(false), 2000);
                                        }}
                                        className="md-btn md-btn-sm md-btn-outlined"
                                        style={{ fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        {copiedModalContent ? (
                                            <>
                                                <CheckCheck size={13} style={{ color: 'var(--success)' }} />
                                                <span style={{ color: 'var(--success)' }}>Copied!</span>
                                            </>
                                        ) : (
                                            <>
                                                <Copy size={13} />
                                                <span>Copy Code</span>
                                            </>
                                        )}
                                    </button>
                                )}
                                <button 
                                    type="button"
                                    onClick={() => handleDownloadFile(previewModal.sub)}
                                    disabled={downloadingSubId === (previewModal.sub?._id || previewModal.sub?.sessionId)}
                                    className="md-btn md-btn-sm md-btn-primary"
                                    style={{ fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                >
                                    <Download size={13} />
                                    <span>Download</span>
                                </button>
                                <button className="md-icon-btn" onClick={() => setPreviewModal(null)}>
                                    <X size={20} />
                                </button>
                            </div>
                        </div>

                        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 0', minHeight: '260px' }}>
                            {previewModal.loading ? (
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 0', gap: '12px' }}>
                                    <div className="md-spinner" style={{ width: '28px', height: '28px' }}></div>
                                    <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Loading solution preview...</span>
                                </div>
                            ) : previewModal.error ? (
                                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--danger)' }}>
                                    <AlertCircle size={28} style={{ margin: '0 auto 8px', display: 'block' }} />
                                    <p>{previewModal.error}</p>
                                </div>
                            ) : previewModal.type === 'code' ? (
                                <div style={{
                                    background: 'var(--bg-card)',
                                    border: '1px solid var(--border-color)',
                                    borderRadius: '6px',
                                    overflow: 'hidden'
                                }}>
                                    <div style={{
                                        padding: '6px 12px',
                                        background: 'var(--bg-muted)',
                                        borderBottom: '1px solid var(--border-color)',
                                        fontSize: '11.5px',
                                        color: 'var(--text-muted)',
                                        display: 'flex',
                                        justifyContent: 'space-between'
                                    }}>
                                        <span>Format: .{previewModal.ext}</span>
                                        <span>{previewModal.content.split('\n').length} lines • {previewModal.content.length} chars</span>
                                    </div>
                                    <pre style={{
                                        margin: 0,
                                        padding: '16px',
                                        fontFamily: 'Consolas, Monaco, "Courier New", monospace',
                                        fontSize: '13px',
                                        lineHeight: 1.6,
                                        overflowX: 'auto',
                                        maxHeight: '520px',
                                        whiteSpace: 'pre-wrap',
                                        wordBreak: 'break-word',
                                        color: 'var(--text-main)'
                                    }}>
                                        <code>{previewModal.content}</code>
                                    </pre>
                                </div>
                            ) : previewModal.type === 'pdf' ? (
                                <iframe 
                                    src={previewModal.url}
                                    title={previewModal.filename}
                                    style={{ width: '100%', height: '560px', border: '1px solid var(--border-color)', borderRadius: '6px' }}
                                />
                            ) : previewModal.type === 'image' ? (
                                <div style={{ textAlign: 'center' }}>
                                    <img 
                                        src={previewModal.url} 
                                        alt={previewModal.filename} 
                                        style={{ maxWidth: '100%', maxHeight: '520px', objectFit: 'contain', borderRadius: '6px', border: '1px solid var(--border-color)' }} 
                                    />
                                </div>
                            ) : (
                                <div style={{ padding: '24px', textAlign: 'center', background: 'var(--bg-muted)', borderRadius: '8px', border: '1px dashed var(--border-color)' }}>
                                    <FileText size={42} style={{ color: 'var(--primary)', margin: '0 auto 12px', display: 'block' }} />
                                    <h4 style={{ margin: '0 0 6px 0', fontSize: '15px' }}>{previewModal.filename}</h4>
                                    <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '0 0 16px 0' }}>
                                        This is a binary document file (<strong>.{previewModal.ext}</strong>). Direct browser in-tab rendering is not supported for binary Office or archive formats. Click below to download and open it in your desktop application.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => handleDownloadFile(previewModal.sub)}
                                        disabled={downloadingSubId === (previewModal.sub?._id || previewModal.sub?.sessionId)}
                                        className="md-btn md-btn-primary"
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', margin: '0 auto' }}
                                    >
                                        <Download size={15} />
                                        <span>Download {previewModal.filename}</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                </ModalPortal>
            )}
        </div>
    );
}
