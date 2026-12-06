import React, { useState, useEffect, useMemo } from 'react';
import { Smartphone, Camera, AlertTriangle, CheckCircle2, WifiOff, RefreshCw, Eye } from 'lucide-react';
import api, { assetUrl } from '../services/api';
import notify from '../utils/notify';

const SIDE_TYPE_LABELS = {
    secondary_camera_obstructed: 'Side Camera Obstructed',
    secondary_camera_moved: 'Side Camera Moved',
    secondary_camera_disconnected: 'Side Camera Disconnected',
    no_face_detected: 'Candidate Absent (Side View)',
    second_person_detected: 'Second Person (Side View)',
    cell_phone: 'Cell Phone on Desk (Side View)',
    unauthorized_object: 'Unauthorized Desk Object (Side View)'
};

const isSideAlert = (v) =>
    v && (v.source === 'side_camera' || String(v.type || '').startsWith('secondary_camera_'));

export default function SideCameraAlerts({
    violations = [],
    activeSessions = [],
    examFilter = null,
    secondaryCameraStatuses = {},
    secondaryCameraMeta = {},
    onSelectSessionForReview
}) {
    const [fetchedViolations, setFetchedViolations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [requestingSnapshotId, setRequestingSnapshotId] = useState(null);

    useEffect(() => {
        let mounted = true;
        const loadSideViolations = async () => {
            try {
                const params = new URLSearchParams({ active: 'true' });
                if (examFilter) params.set('examId', examFilter);
                const res = await api.get(`/violations?${params.toString()}`);
                if (!mounted) return;
                const list = Array.isArray(res.data) ? res.data.filter(isSideAlert) : [];
                setFetchedViolations(list);
            } catch (err) {
                console.warn('Could not load side-camera violations:', err);
            } finally {
                if (mounted) setLoading(false);
            }
        };
        loadSideViolations();
        return () => { mounted = false; };
    }, [examFilter]);

    const filteredSessions = useMemo(() => {
        return (activeSessions || []).filter((s) => {
            if (examFilter && String(s.examId || '').toUpperCase() !== String(examFilter).toUpperCase()) {
                return false;
            }
            return Boolean(
                s.requireSecondaryCamera ||
                s.secondaryCamera?.paired ||
                secondaryCameraStatuses[s._id] ||
                secondaryCameraMeta[s._id]
            );
        });
    }, [activeSessions, examFilter, secondaryCameraStatuses, secondaryCameraMeta]);

    const sessionMap = useMemo(() => {
        const map = new Map();
        (activeSessions || []).forEach((s) => map.set(String(s._id), s));
        return map;
    }, [activeSessions]);

    const sideViolations = useMemo(() => {
        const byId = new Map();
        const addItem = (v) => {
            if (!isSideAlert(v)) return;
            if (examFilter) {
                const vExam = v.examId || sessionMap.get(String(v.sessionId))?.examId;
                if (vExam && String(vExam).toUpperCase() !== String(examFilter).toUpperCase()) return;
            }
            const key = String(v._id || v.eventId || `${v.sessionId}-${v.type}-${v.timestamp}`);
            if (!byId.has(key)) byId.set(key, v);
        };
        (violations || []).forEach(addItem);
        (fetchedViolations || []).forEach(addItem);
        return Array.from(byId.values()).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    }, [violations, fetchedViolations, examFilter, sessionMap]);

    const handleCaptureDeskCheck = async (sessionId, studentLabel) => {
        setRequestingSnapshotId(sessionId);
        try {
            await api.post(`/sessions/${sessionId}/request-side-snapshot`);
            notify.success('Desk Check Requested', `Waiting for side-camera snapshot from ${studentLabel}.`);
        } catch (err) {
            notify.error('Desk Check Failed', err.response?.data?.error || 'Phone is not currently connected.');
        } finally {
            setRequestingSnapshotId(null);
        }
    };

    const getSeverityStyle = (sev) => {
        const n = Number(sev) || 3;
        if (n >= 5) return { bg: 'var(--danger-soft)', color: 'var(--danger-text)', label: 'Critical · S5' };
        if (n >= 4) return { bg: 'var(--warning-soft)', color: 'var(--warning-text)', label: 'High · S4' };
        return { bg: 'var(--primary-soft)', color: 'var(--primary)', label: `Medium · S${n}` };
    };

    return (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            height: '100%',
            maxHeight: '100%',
            minHeight: 0,
            overflowY: 'auto',
            paddingRight: '4px'
        }}>
            {/* Paired Side-Camera Status Strip */}
            <div style={{
                background: 'var(--glass-card-bg)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '14px 16px'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Smartphone size={15} style={{ color: 'var(--primary)' }} />
                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
                            Paired Side Cameras ({filteredSessions.length})
                        </span>
                    </div>
                    <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        On-device MediaPipe + EfficientDet-Lite0
                    </span>
                </div>

                {filteredSessions.length === 0 ? (
                    <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', padding: '8px 0' }}>
                        No candidates with a paired side camera in this exam yet.
                    </div>
                ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                        {filteredSessions.map((s) => {
                            const sid = String(s._id);
                            const liveMeta = secondaryCameraMeta[sid] || {};
                            const status = secondaryCameraStatuses[sid] || s.secondaryCamera?.status || 'not_paired';
                            const refPhoto = liveMeta.referencePhoto || s.secondaryCamera?.referencePhoto || null;
                            const fixedStand = liveMeta.fixedStandMode ?? s.secondaryCamera?.fixedStandMode;
                            const isVerified = status === 'verified';
                            const isLost = status === 'lost';
                            const studentLabel = s.studentName || s.rollNumber || s.studentId || 'Candidate';

                            return (
                                <div key={sid} style={{
                                    display: 'flex',
                                    gap: '12px',
                                    padding: '10px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--border-subtle)',
                                    background: 'var(--bg-subtle)'
                                }}>
                                    <div style={{
                                        width: '84px',
                                        height: '62px',
                                        borderRadius: '8px',
                                        overflow: 'hidden',
                                        background: '#121317',
                                        flexShrink: 0,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        border: '1px solid var(--border-subtle)'
                                    }}>
                                        {refPhoto ? (
                                            <img
                                                src={assetUrl(refPhoto)}
                                                alt={`${studentLabel} desk baseline`}
                                                style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                                onClick={() => onSelectSessionForReview && onSelectSessionForReview(sid)}
                                            />
                                        ) : (
                                            <Camera size={18} style={{ color: '#64748b' }} />
                                        )}
                                    </div>
                                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                                        <div>
                                            <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {studentLabel}
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                                                <span style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    fontSize: '11px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px',
                                                    background: isVerified ? 'var(--success-soft)' : isLost ? 'var(--danger-soft)' : 'var(--warning-soft)',
                                                    color: isVerified ? 'var(--success-text)' : isLost ? 'var(--danger-text)' : 'var(--warning-text)'
                                                }}>
                                                    {isVerified ? <CheckCircle2 size={11} /> : isLost ? <WifiOff size={11} /> : <Smartphone size={11} />}
                                                    {status.replace('_', ' ')}
                                                </span>
                                                {fixedStand && (
                                                    <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontWeight: 500 }}>
                                                        Fixed Stand
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                                            <button
                                                type="button"
                                                disabled={!isVerified || requestingSnapshotId === sid}
                                                onClick={() => handleCaptureDeskCheck(sid, studentLabel)}
                                                style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                    padding: '4px 9px', borderRadius: '6px', fontSize: '11px', fontWeight: 600,
                                                    border: '1px solid var(--border-subtle)', background: 'var(--bg-card)',
                                                    color: 'var(--text-main)', cursor: isVerified ? 'pointer' : 'not-allowed',
                                                    opacity: isVerified ? 1 : 0.55
                                                }}
                                            >
                                                <RefreshCw size={11} className={requestingSnapshotId === sid ? 'spin' : ''} />
                                                Desk Check
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onSelectSessionForReview && onSelectSessionForReview(sid)}
                                                style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    padding: '4px 9px', borderRadius: '6px', fontSize: '11px', fontWeight: 600,
                                                    border: 'none', background: 'var(--primary-soft)', color: 'var(--primary)', cursor: 'pointer'
                                                }}
                                            >
                                                <Eye size={11} /> Inspect
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Side-Camera Alerts Feed */}
            <div style={{
                background: 'var(--glass-card-bg)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '14px 16px'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <AlertTriangle size={15} style={{ color: 'var(--warning-text)' }} />
                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
                            Side-Camera Alerts ({sideViolations.length})
                        </span>
                    </div>
                </div>

                {loading ? (
                    <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', padding: '16px 0' }}>
                        Loading side-camera alerts...
                    </div>
                ) : sideViolations.length === 0 ? (
                    <div style={{
                        padding: '28px 16px',
                        textAlign: 'center',
                        borderRadius: '10px',
                        border: '1px dashed var(--border-subtle)',
                        color: 'var(--text-muted)',
                        fontSize: '13px'
                    }}>
                        No side-camera alerts recorded yet for active exams. Alerts for obstruction, phone movement, disconnection, absence, second person, or desk objects will appear here in real time.
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {sideViolations.map((v) => {
                            const sev = getSeverityStyle(v.severity);
                            const sess = sessionMap.get(String(v.sessionId));
                            const studentLabel = sess?.studentName || sess?.rollNumber || sess?.studentId || `Session ${String(v.sessionId || '').slice(-6)}`;
                            const label = SIDE_TYPE_LABELS[v.type] || String(v.type || 'Side Alert').replace(/_/g, ' ');
                            const timeStr = v.timestamp ? new Date(v.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

                            return (
                                <div
                                    key={String(v._id || v.eventId || `${v.sessionId}-${v.timestamp}`)}
                                    onClick={() => onSelectSessionForReview && v.sessionId && onSelectSessionForReview(v.sessionId)}
                                    style={{
                                        display: 'flex',
                                        gap: '12px',
                                        padding: '12px',
                                        borderRadius: '10px',
                                        border: '1px solid var(--border-subtle)',
                                        background: 'var(--bg-subtle)',
                                        cursor: 'pointer',
                                        alignItems: 'center'
                                    }}
                                >
                                    {v.screenshotPath ? (
                                        <img
                                            src={assetUrl(v.screenshotPath)}
                                            alt={label}
                                            style={{
                                                width: '104px',
                                                height: '70px',
                                                borderRadius: '8px',
                                                objectFit: 'cover',
                                                background: '#121317',
                                                border: '1px solid var(--border-subtle)',
                                                flexShrink: 0
                                            }}
                                        />
                                    ) : (
                                        <div style={{
                                            width: '104px',
                                            height: '70px',
                                            borderRadius: '8px',
                                            background: '#121317',
                                            border: '1px solid var(--border-subtle)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0
                                        }}>
                                            <WifiOff size={18} style={{ color: '#94a3b8' }} />
                                        </div>
                                    )}

                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                                            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>{label}</span>
                                            <span style={{
                                                fontSize: '11px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px',
                                                background: sev.bg, color: sev.color, fontFamily: 'var(--font-mono)'
                                            }}>
                                                {sev.label}
                                            </span>
                                            <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginLeft: 'auto', fontFamily: 'var(--font-mono)' }}>
                                                {timeStr}
                                            </span>
                                        </div>
                                        <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                                            {v.details?.reason || 'Detected by secondary desk camera'}
                                        </div>
                                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                                            {studentLabel}{sess?.rollNumber ? ` · ${sess.rollNumber}` : ''}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
