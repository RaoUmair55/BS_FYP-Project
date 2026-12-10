import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { assetUrl } from '../../services/api';
import AnalyticsView from './AnalyticsView';
import AssetManagerView from './AssetManagerView';
import AuditLogView from './AuditLogView';
import UserManagerView from './UserManagerView';
import { 
    Shield, 
    BarChart3, 
    FolderKanban, 
    ScrollText, 
    Users,
    X, 
    Download, 
    ExternalLink, 
    AlertTriangle, 
    Trash2, 
    Copy, 
    Check, 
    FileText,
    FolderX,
    Wifi
} from 'lucide-react';
import './AdminDashboard.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function AdminDashboard({ connected = true, socket = null, onNavigateExams, onNavigateMonitoring }) {
    const { authFetch, teacher } = useAuth();

    const [activeSubtab, setActiveSubtab] = useState('analytics'); // 'analytics' | 'assets' | 'audit' | 'users'

    // Data States
    const [stats, setStats] = useState(null);
    const [loadingStats, setLoadingStats] = useState(false);

    const [assets, setAssets] = useState([]);
    const [loadingAssets, setLoadingAssets] = useState(false);

    const [auditLogs, setAuditLogs] = useState([]);
    const [loadingLogs, setLoadingLogs] = useState(false);

    const [users, setUsers] = useState([]);
    const [loadingUsers, setLoadingUsers] = useState(false);

    // Modal States
    const [previewItem, setPreviewItem] = useState(null);
    const [singleDeleteItem, setSingleDeleteItem] = useState(null);
    const [batchDeleteItems, setBatchDeleteItems] = useState(null);
    const [showPurgeModal, setShowPurgeModal] = useState(false);
    const [purgeExamId, setPurgeExamId] = useState('');
    const [purgeLoading, setPurgeLoading] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);
    const [syncingStorage, setSyncingStorage] = useState(false);

    // Notification toast
    const [toast, setToast] = useState(null);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 4000);
    };

    // 1. Fetch Stats
    const fetchStats = async () => {
        setLoadingStats(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/stats`);
            if (res.ok) {
                const data = await res.json();
                setStats(data);
            }
        } catch (err) {
            console.error('Failed to load stats:', err);
        } finally {
            setLoadingStats(false);
        }
    };

    // 2. Fetch Assets
    const fetchAssets = async () => {
        setLoadingAssets(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/assets?type=all&limit=2000`);
            if (res.ok) {
                const data = await res.json();
                setAssets(data.items || []);
            }
        } catch (err) {
            console.error('Failed to load assets:', err);
        } finally {
            setLoadingAssets(false);
        }
    };

    const handleRefreshAssets = () => {
        fetchAssets();
        fetchStats();
    };

    const handleSyncStorage = async () => {
        setSyncingStorage(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/assets/sync-storage`, {
                method: 'POST'
            });
            if (res.ok) {
                const result = await res.json();
                if (result.removed > 0) {
                    showToast(`Synced ${result.checked} links — cleaned ${result.removed} deleted/broken file references.`);
                } else {
                    showToast(`All ${result.checked} stored asset links are valid and in sync.`);
                }
                fetchAssets();
                fetchStats();
                fetchAuditLogs();
            } else {
                const err = await res.json().catch(() => ({}));
                showToast(err.error || `Sync failed (HTTP ${res.status}) — if you just deployed, wait 1–2 min for Render to finish updating.`, 'error');
            }
        } catch (err) {
            showToast('Network error while syncing storage', 'error');
        } finally {
            setSyncingStorage(false);
        }
    };

    // 3. Fetch Audit Logs
    const fetchAuditLogs = async () => {
        setLoadingLogs(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/audit-logs?limit=100`);
            if (res.ok) {
                const data = await res.json();
                setAuditLogs(data.logs || []);
            }
        } catch (err) {
            console.error('Failed to load audit logs:', err);
        } finally {
            setLoadingLogs(false);
        }
    };

    // 4. Fetch Users
    const fetchUsers = async () => {
        setLoadingUsers(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/users?limit=100`);
            if (res.ok) {
                const data = await res.json();
                setUsers(data.users || []);
            }
        } catch (err) {
            console.error('Failed to load users:', err);
        } finally {
            setLoadingUsers(false);
        }
    };

    // Initial Fetch & Refresh on Tab Change
    useEffect(() => {
        fetchStats();
        fetchAssets();
        fetchAuditLogs();
        fetchUsers();
    }, []);

    // Role Change Handler
    const handleRoleChange = async (userId, newRole) => {
        try {
            const res = await authFetch(`${API_BASE}/admin/users/${userId}/role`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ role: newRole })
            });
            if (res.ok) {
                showToast(`Role updated to ${newRole.toUpperCase()} successfully.`);
                fetchUsers();
                fetchAuditLogs();
            } else {
                const err = await res.json();
                showToast(err.error || 'Failed to update role', 'error');
            }
        } catch (err) {
            showToast('Network error while updating role', 'error');
        }
    };

    // Delete User Handler (Super Admin: teachers & admins; Admin: teachers only)
    const handleDeleteUser = async (userId) => {
        try {
            const res = await authFetch(`${API_BASE}/admin/users/${userId}`, {
                method: 'DELETE'
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                showToast(data.message || 'User account deleted successfully.');
                fetchUsers();
                fetchAuditLogs();
            } else {
                showToast(data.error || 'Failed to delete user', 'error');
            }
        } catch (err) {
            showToast('Network error while deleting user', 'error');
        }
    };

    // Delete single asset handler
    const confirmDeleteSingle = async () => {
        if (!singleDeleteItem) return;
        setActionLoading(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/assets/${singleDeleteItem.assetType}/${singleDeleteItem.id}`, {
                method: 'DELETE'
            });
            if (res.ok) {
                showToast('Asset permanently deleted from Cloudinary and database.');
                setSingleDeleteItem(null);
                fetchAssets();
                fetchStats();
                fetchAuditLogs();
            } else {
                const err = await res.json();
                showToast(err.error || 'Failed to delete asset', 'error');
            }
        } catch (err) {
            showToast('Network error while deleting asset', 'error');
        } finally {
            setActionLoading(false);
        }
    };

    // Batch delete handler
    const confirmDeleteBatch = async () => {
        if (!batchDeleteItems || batchDeleteItems.length === 0) return;
        setActionLoading(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/assets/batch-delete`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: batchDeleteItems })
            });
            if (res.ok) {
                const result = await res.json();
                showToast(`Batch deleted ${result.deletedCount} assets successfully.`);
                setBatchDeleteItems(null);
                fetchAssets();
                fetchStats();
                fetchAuditLogs();
            } else {
                const err = await res.json();
                showToast(err.error || 'Batch delete failed', 'error');
            }
        } catch (err) {
            showToast('Network error during batch delete', 'error');
        } finally {
            setActionLoading(false);
        }
    };

    // Purge exam assets handler
    const handlePurgeExam = async () => {
        if (!purgeExamId.trim()) return;
        setPurgeLoading(true);
        try {
            const res = await authFetch(`${API_BASE}/admin/assets/purge-exam`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    examId: purgeExamId.trim(),
                    purgePapers: true,
                    purgeScreenshots: true,
                    purgeVerification: true
                })
            });
            if (res.ok) {
                const result = await res.json();
                showToast(`Purged ${result.totalPurged} files for Exam ${purgeExamId}.`);
                setShowPurgeModal(false);
                setPurgeExamId('');
                fetchAssets();
                fetchStats();
                fetchAuditLogs();
            } else {
                const err = await res.json();
                showToast(err.error || 'Purge failed', 'error');
            }
        } catch (err) {
            showToast('Network error during purge', 'error');
        } finally {
            setPurgeLoading(false);
        }
    };

    // Export Audit Logs as CSV
    const handleExportCSV = async () => {
        try {
            const res = await authFetch(`${API_BASE}/admin/audit-logs/export`);
            if (res.ok) {
                const blob = await res.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `IntegrityFlow_Audit_Log_${new Date().toISOString().substring(0, 10)}.csv`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                showToast('Audit log CSV exported successfully.');
            }
        } catch (err) {
            showToast('Failed to export audit log CSV', 'error');
        }
    };

    return (
        <div className="admin-dashboard-container">
            
            {/* Toast Notification */}
            {toast && (
                <div style={{
                    position: 'fixed',
                    bottom: '24px',
                    right: '24px',
                    background: toast.type === 'error' ? 'var(--danger-bg)' : 'var(--success-bg)',
                    color: 'var(--text-on-color)',
                    padding: '12px 20px',
                    borderRadius: '8px',
                    boxShadow: '0 4px 14px rgba(0,0,0,0.2)',
                    fontSize: '13px',
                    fontWeight: 500,
                    zIndex: 10000,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px'
                }}>
                    <span>{toast.message}</span>
                    <button onClick={() => setToast(null)} style={{ background: 'none', border: 'none', color: 'var(--text-on-color)', cursor: 'pointer', padding: 0 }}>
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* Header Section */}
            <div className="admin-header">
                <div className="admin-title-area">
                    <div className="admin-icon-bubble">
                        <Shield size={22} />
                    </div>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <h1 className="admin-heading">System Administration</h1>
                            <button
                                type="button"
                                onClick={() => { if (!connected) socket?.connect?.(); }}
                                title={connected ? 'Real-time Socket.IO event mesh connected' : 'Click to reconnect Socket.IO mesh'}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '3px 10px',
                                    borderRadius: '7px',
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    border: connected ? '1px solid rgba(22, 163, 74, 0.3)' : '1px solid rgba(217, 119, 6, 0.35)',
                                    background: connected ? 'var(--success-soft)' : 'var(--warning-soft)',
                                    color: connected ? 'var(--success)' : 'var(--warning)',
                                    cursor: connected ? 'default' : 'pointer'
                                }}
                            >
                                <Wifi size={12} />
                                <span>{connected ? 'Socket Mesh Online' : 'Mesh Reconnecting'}</span>
                            </button>
                        </div>
                        <p className="admin-subheading">Real-time infrastructure health, evidence storage, audit records, and examiner access</p>
                    </div>
                </div>

                {/* Sub-navigation Tabs */}
                <div className="admin-subtabs">
                    <button 
                        className={`admin-subtab-btn ${activeSubtab === 'analytics' ? 'active' : ''}`}
                        onClick={() => setActiveSubtab('analytics')}
                    >
                        <BarChart3 size={16} />
                        Overview
                    </button>
                    <button 
                        className={`admin-subtab-btn ${activeSubtab === 'assets' ? 'active' : ''}`}
                        onClick={() => setActiveSubtab('assets')}
                    >
                        <FolderKanban size={16} />
                        Evidence & Storage ({stats?.storage?.totalAssets ?? assets.length})
                    </button>
                    <button 
                        className={`admin-subtab-btn ${activeSubtab === 'audit' ? 'active' : ''}`}
                        onClick={() => setActiveSubtab('audit')}
                    >
                        <ScrollText size={16} />
                        Audit Log
                    </button>
                    <button 
                        className={`admin-subtab-btn ${activeSubtab === 'users' ? 'active' : ''}`}
                        onClick={() => setActiveSubtab('users')}
                    >
                        <Users size={16} />
                        Users & Access ({users.length})
                    </button>
                </div>
            </div>

            {/* Active Sub-view Rendering */}
            {activeSubtab === 'analytics' && (
                <AnalyticsView 
                    stats={stats} 
                    loading={loadingStats} 
                    assets={assets}
                    onPreview={(item) => setPreviewItem(item)}
                    onSwitchToAssets={() => setActiveSubtab('assets')}
                />
            )}

            {activeSubtab === 'assets' && (
                <AssetManagerView 
                    assets={assets}
                    loading={loadingAssets}
                    onRefresh={handleRefreshAssets}
                    onSyncStorage={handleSyncStorage}
                    syncingStorage={syncingStorage}
                    onDeleteSingle={(item) => setSingleDeleteItem(item)}
                    onDeleteBatch={(items) => setBatchDeleteItems(items)}
                    onPurgeExam={() => setShowPurgeModal(true)}
                    onPreview={(item) => setPreviewItem(item)}
                />
            )}

            {activeSubtab === 'audit' && (
                <AuditLogView 
                    logs={auditLogs}
                    loading={loadingLogs}
                    onRefresh={fetchAuditLogs}
                    onExportCSV={handleExportCSV}
                />
            )}

            {activeSubtab === 'users' && (
                <UserManagerView 
                    users={users}
                    loading={loadingUsers}
                    onRefresh={fetchUsers}
                    onRoleChange={handleRoleChange}
                    onDeleteUser={handleDeleteUser}
                    currentUserId={teacher?.id || teacher?._id}
                    currentUserRole={teacher?.role}
                />
            )}

            {/* 1. Google Drive Style Lightbox Preview Modal */}
            {previewItem && (
                <div className="lightbox-overlay" onClick={() => setPreviewItem(null)}>
                    <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
                        <div className="lightbox-header">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <FileText size={20} color="var(--primary)" />
                                <div>
                                    <div style={{ fontWeight: 600, fontSize: '15px', color: 'var(--text-main)' }}>
                                        {previewItem.title}
                                    </div>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                        {previewItem.filename} &bull; Exam: {previewItem.examId || 'N/A'}
                                    </div>
                                </div>
                            </div>
                            <button className="asset-icon-btn" onClick={() => setPreviewItem(null)}>
                                <X size={18} />
                            </button>
                        </div>

                        <div className="lightbox-body">
                            {previewItem.assetType === 'verification' || previewItem.assetType === 'screenshot' || (previewItem.url && previewItem.url.match(/\.(jpg|jpeg|png|webp)/i)) ? (
                                <img src={assetUrl(previewItem.url)} alt={previewItem.title} className="lightbox-img" />
                            ) : (
                                <div style={{ color: 'var(--text-on-color)', textAlign: 'center', padding: '40px' }}>
                                    <FileText size={64} color="#94a3b8" style={{ margin: '0 auto 16px auto' }} />
                                    <div style={{ fontSize: '16px', fontWeight: 600 }}>PDF / Document File</div>
                                    <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '6px' }}>Click download below to open directly from storage.</div>
                                </div>
                            )}
                        </div>

                        <div className="lightbox-footer">
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                {previewItem.candidateName && <span>Candidate: <strong>{previewItem.candidateName}</strong> | </span>}
                                <span>Uploaded: {new Date(previewItem.createdAt).toLocaleString()}</span>
                            </div>
                            <div style={{ display: 'flex', gap: '8px' }}>
                                <a 
                                    href={assetUrl(previewItem.url)} 
                                    target="_blank" 
                                    rel="noreferrer"
                                    className="google-btn google-btn-outlined"
                                >
                                    <ExternalLink size={14} />
                                    Open Direct Link
                                </a>
                                <a 
                                    href={assetUrl(previewItem.url)} 
                                    download={previewItem.filename}
                                    className="google-btn google-btn-primary"
                                >
                                    <Download size={14} />
                                    Download File
                                </a>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* 2. Single Delete Confirmation Modal */}
            {singleDeleteItem && (
                <div className="lightbox-overlay" onClick={() => !actionLoading && setSingleDeleteItem(null)}>
                    <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-dialog-header">
                            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--danger-soft)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <AlertTriangle size={20} />
                            </div>
                            <h3 className="modal-dialog-title">Delete Stored File?</h3>
                        </div>
                        <div className="modal-dialog-body">
                            Are you sure you want to permanently delete <strong>{singleDeleteItem.filename || singleDeleteItem.title}</strong>?
                            <br /><br />
                            This will permanently destroy the file from Cloudinary and remove its link from the database. This action cannot be undone.
                        </div>
                        <div className="modal-dialog-actions">
                            <button 
                                className="google-btn google-btn-outlined" 
                                onClick={() => setSingleDeleteItem(null)}
                                disabled={actionLoading}
                            >
                                Cancel
                            </button>
                            <button 
                                className="google-btn google-btn-danger" 
                                onClick={confirmDeleteSingle}
                                disabled={actionLoading}
                            >
                                {actionLoading ? 'Deleting...' : 'Delete Permanently'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 3. Batch Delete Confirmation Modal */}
            {batchDeleteItems && (
                <div className="lightbox-overlay" onClick={() => !actionLoading && setBatchDeleteItems(null)}>
                    <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-dialog-header">
                            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--danger-soft)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <AlertTriangle size={20} />
                            </div>
                            <h3 className="modal-dialog-title">Batch Delete Files?</h3>
                        </div>
                        <div className="modal-dialog-body">
                            You are about to permanently delete <strong>{batchDeleteItems.length} selected files</strong> from Cloudinary storage.
                            <br /><br />
                            All associated database records will be cleaned up. This action is irreversible.
                        </div>
                        <div className="modal-dialog-actions">
                            <button 
                                className="google-btn google-btn-outlined" 
                                onClick={() => setBatchDeleteItems(null)}
                                disabled={actionLoading}
                            >
                                Cancel
                            </button>
                            <button 
                                className="google-btn google-btn-danger" 
                                onClick={confirmDeleteBatch}
                                disabled={actionLoading}
                            >
                                {actionLoading ? 'Deleting...' : `Delete ${batchDeleteItems.length} Files`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 4. Purge by Exam Modal */}
            {showPurgeModal && (
                <div className="lightbox-overlay" onClick={() => !purgeLoading && setShowPurgeModal(false)}>
                    <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-dialog-header">
                            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--danger-soft)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <FolderX size={20} />
                            </div>
                            <h3 className="modal-dialog-title">Purge All Media for Exam</h3>
                        </div>
                        <div className="modal-dialog-body">
                            Enter the Exam Code or ID to purge all stored question papers, candidate camera verification photos, and violation screenshots from Cloudinary.
                            <div style={{ marginTop: '16px' }}>
                                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '6px' }}>
                                    Exam Code / Exam ID:
                                </label>
                                <input 
                                    type="text" 
                                    placeholder="e.g. EXAM-ZY58XJ" 
                                    className="google-select"
                                    style={{ width: '100%', boxSizing: 'border-box' }}
                                    value={purgeExamId}
                                    onChange={(e) => setPurgeExamId(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="modal-dialog-actions">
                            <button 
                                className="google-btn google-btn-outlined" 
                                onClick={() => setShowPurgeModal(false)}
                                disabled={purgeLoading}
                            >
                                Cancel
                            </button>
                            <button 
                                className="google-btn google-btn-danger" 
                                onClick={handlePurgeExam}
                                disabled={purgeLoading || !purgeExamId.trim()}
                            >
                                {purgeLoading ? 'Purging Files...' : 'Purge All Exam Media'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
