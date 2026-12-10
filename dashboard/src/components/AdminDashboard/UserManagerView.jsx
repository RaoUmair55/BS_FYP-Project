import React, { useState } from 'react';
import { 
    Users, 
    Shield, 
    Search, 
    RefreshCw, 
    UserX, 
    Layers, 
    Mail, 
    ShieldCheck, 
    Lock,
    Trash2
} from 'lucide-react';

export default function UserManagerView({ 
    users, 
    loading, 
    onRefresh, 
    onRoleChange, 
    onDeleteUser,
    currentUserId,
    currentUserRole
}) {
    const [roleFilter, setRoleFilter] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedUserForRoleChange, setSelectedUserForRoleChange] = useState(null);
    const [selectedUserForDelete, setSelectedUserForDelete] = useState(null);
    const [isUpdating, setIsUpdating] = useState(false);

    const isActorSuperAdmin = currentUserRole === 'super_admin';

    const filteredUsers = (users || []).filter(u => {
        if (roleFilter === 'admin' && u.role !== 'admin' && u.role !== 'super_admin') return false;
        if (roleFilter === 'teacher' && u.role !== 'teacher') return false;
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            const matchName = (u.name || '').toLowerCase().includes(q);
            const matchEmail = (u.email || '').toLowerCase().includes(q);
            return matchName || matchEmail;
        }
        return true;
    });

    const handleConfirmRoleChange = async () => {
        if (!selectedUserForRoleChange) return;
        const newRole = selectedUserForRoleChange.role === 'admin' ? 'teacher' : 'admin';
        setIsUpdating(true);
        try {
            await onRoleChange(selectedUserForRoleChange.id, newRole);
            setSelectedUserForRoleChange(null);
        } finally {
            setIsUpdating(false);
        }
    };

    const handleConfirmDelete = async () => {
        if (!selectedUserForDelete || !onDeleteUser) return;
        setIsUpdating(true);
        try {
            await onDeleteUser(selectedUserForDelete.id);
            setSelectedUserForDelete(null);
        } finally {
            setIsUpdating(false);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            
            {/* Toolbar */}
            <div className="admin-toolbar">
                <div className="admin-filter-group">
                    <div className="google-search-input">
                        <Search size={16} color="var(--text-muted)" />
                        <input 
                            type="text" 
                            placeholder="Search examiner by name or email..." 
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>

                    <select 
                        className="google-select"
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value)}
                    >
                        <option value="all">All Roles</option>
                        <option value="admin">Administrators</option>
                        <option value="teacher">Examiners / Teachers</option>
                    </select>

                    <button className="google-btn google-btn-outlined" onClick={onRefresh} title="Refresh users list">
                        <RefreshCw size={14} className={loading ? 'spin' : ''} />
                        Refresh
                    </button>
                </div>

                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                    Total Users: <strong>{filteredUsers.length}</strong>
                </div>
            </div>

            {/* Main Table */}
            {loading ? (
                <div style={{ padding: '60px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    <div className="auth-spinner" style={{ margin: '0 auto 16px auto' }}></div>
                    <span>Loading registered users & examiners...</span>
                </div>
            ) : filteredUsers.length === 0 ? (
                <div className="admin-card" style={{ padding: '60px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    <Users size={40} color="var(--text-muted)" style={{ margin: '0 auto 12px auto' }} />
                    <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>No users found</div>
                    <div style={{ fontSize: '13px' }}>No user accounts match your selected filter criteria.</div>
                </div>
            ) : (
                <div className="admin-table-container">
                    <table className="admin-table">
                        <thead>
                            <tr>
                                <th>Examiner / User</th>
                                <th>Role</th>
                                <th>Exams Created</th>
                                <th>Registered Date</th>
                                <th style={{ textAlign: 'right' }}>Account &amp; Role Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredUsers.map(user => {
                                const isSuperAdmin = user.role === 'super_admin';
                                const isAdmin = user.role === 'admin';
                                const isSelf = currentUserId && String(currentUserId) === String(user.id);
                                const canChangeRole = isActorSuperAdmin && !isSuperAdmin && !isSelf;
                                const canDelete = !isSuperAdmin && !isSelf && (isActorSuperAdmin || user.role === 'teacher');
                                const hasLiveExams = (user.activeExamsCount || 0) > 0;

                                return (
                                    <tr key={user.id}>
                                        <td>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                <div style={{
                                                    width: '32px',
                                                    height: '32px',
                                                    borderRadius: '50%',
                                                    background: isSuperAdmin ? '#0f172a' : isAdmin ? 'var(--primary-bg)' : 'var(--bg-muted)',
                                                    color: (isSuperAdmin || isAdmin) ? 'var(--text-on-color)' : 'var(--text-main)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    fontSize: '13px',
                                                    fontWeight: 700
                                                }}>
                                                    {(user.name || 'U')[0].toUpperCase()}
                                                </div>
                                                <div>
                                                    <div style={{ fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                        {user.name}
                                                        {isSelf && (
                                                            <span style={{ fontSize: '10px', background: 'var(--primary-soft)', color: 'var(--primary)', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                                                                YOU
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <Mail size={12} />
                                                        {user.email}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td>
                                            {isSuperAdmin ? (
                                                <span className="admin-chip" style={{ background: '#0f172a', color: '#ffffff', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                    <Lock size={12} />
                                                    <span>Super Admin</span>
                                                </span>
                                            ) : isAdmin ? (
                                                <span className="admin-chip chip-paper" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                    <ShieldCheck size={13} />
                                                    <span>Administrator</span>
                                                </span>
                                            ) : (
                                                <span className="admin-chip chip-verification" style={{ background: 'var(--bg-muted)', color: 'var(--text-muted)' }}>
                                                    Teacher / Examiner
                                                </span>
                                            )}
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--text-main)' }}>
                                                <Layers size={14} color="var(--text-muted)" />
                                                <span>{user.examsCount || 0} exams</span>
                                                {hasLiveExams && (
                                                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--success)', background: 'var(--success-soft)', padding: '1px 6px', borderRadius: '999px' }}>
                                                        {user.activeExamsCount} LIVE
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                            {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'N/A'}
                                        </td>
                                        <td style={{ textAlign: 'right' }}>
                                            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                                                {isSuperAdmin ? (
                                                    <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                        <Lock size={12} />
                                                        Protected Root Account
                                                    </span>
                                                ) : (
                                                    <>
                                                        {canChangeRole && (
                                                            isAdmin ? (
                                                                <button 
                                                                    className="google-btn google-btn-outlined" 
                                                                    onClick={() => setSelectedUserForRoleChange(user)}
                                                                    title="Demote administrator to standard teacher"
                                                                    style={{ fontSize: '12px', padding: '5px 10px' }}
                                                                >
                                                                    <UserX size={13} color="var(--danger)" />
                                                                    Demote
                                                                </button>
                                                            ) : (
                                                                <button 
                                                                    className="google-btn google-btn-primary" 
                                                                    onClick={() => setSelectedUserForRoleChange(user)}
                                                                    title="Promote teacher to Administrator"
                                                                    style={{ fontSize: '12px', padding: '5px 10px' }}
                                                                >
                                                                    <ShieldCheck size={13} />
                                                                    Make Admin
                                                                </button>
                                                            )
                                                        )}

                                                        {canDelete && (
                                                            <button
                                                                className="google-btn google-btn-outlined"
                                                                disabled={hasLiveExams}
                                                                onClick={() => setSelectedUserForDelete(user)}
                                                                title={hasLiveExams ? 'End this user’s active LIVE exam before deleting' : `Delete ${user.role} account`}
                                                                style={{
                                                                    fontSize: '12px',
                                                                    padding: '5px 10px',
                                                                    color: 'var(--danger)',
                                                                    borderColor: 'var(--danger-soft)',
                                                                    opacity: hasLiveExams ? 0.5 : 1,
                                                                    cursor: hasLiveExams ? 'not-allowed' : 'pointer'
                                                                }}
                                                            >
                                                                <Trash2 size={13} />
                                                                Delete
                                                            </button>
                                                        )}

                                                        {!canChangeRole && !canDelete && (
                                                            <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                                                                {isSelf ? 'Current Session' : 'Super Admin Only'}
                                                            </span>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Role Change Confirmation Modal */}
            {selectedUserForRoleChange && (
                <div className="lightbox-overlay" onClick={() => !isUpdating && setSelectedUserForRoleChange(null)}>
                    <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-dialog-header">
                            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: selectedUserForRoleChange.role === 'admin' ? 'var(--danger-soft)' : 'var(--primary-soft)', color: selectedUserForRoleChange.role === 'admin' ? 'var(--danger)' : 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <Shield size={20} />
                            </div>
                            <h3 className="modal-dialog-title">
                                {selectedUserForRoleChange.role === 'admin' ? 'Demote Administrator?' : 'Promote to Administrator?'}
                            </h3>
                        </div>
                        <div className="modal-dialog-body">
                            {selectedUserForRoleChange.role === 'admin' ? (
                                <>
                                    Are you sure you want to remove administrator privileges from <strong>{selectedUserForRoleChange.name}</strong> ({selectedUserForRoleChange.email})?
                                    <br /><br />
                                    They will no longer have access to the Admin &amp; Storage Console, user management, or audit trails.
                                </>
                            ) : (
                                <>
                                    Are you sure you want to promote <strong>{selectedUserForRoleChange.name}</strong> ({selectedUserForRoleChange.email}) to <strong>Administrator</strong>?
                                    <br /><br />
                                    They will be able to manage teacher accounts, storage assets, and audit trails (only the Super Admin can manage or delete other Admins).
                                </>
                            )}
                        </div>
                        <div className="modal-dialog-actions">
                            <button 
                                className="google-btn google-btn-outlined" 
                                onClick={() => setSelectedUserForRoleChange(null)}
                                disabled={isUpdating}
                            >
                                Cancel
                            </button>
                            <button 
                                className={`google-btn ${selectedUserForRoleChange.role === 'admin' ? 'google-btn-danger' : 'google-btn-primary'}`} 
                                onClick={handleConfirmRoleChange}
                                disabled={isUpdating}
                            >
                                {isUpdating ? 'Updating Role...' : selectedUserForRoleChange.role === 'admin' ? 'Demote to Teacher' : 'Promote to Admin'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete User Confirmation Modal */}
            {selectedUserForDelete && (
                <div className="lightbox-overlay" onClick={() => !isUpdating && setSelectedUserForDelete(null)}>
                    <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-dialog-header">
                            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--danger-soft)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <Trash2 size={20} />
                            </div>
                            <h3 className="modal-dialog-title">
                                Delete {selectedUserForDelete.role === 'admin' ? 'Administrator' : 'Teacher'} Account?
                            </h3>
                        </div>
                        <div className="modal-dialog-body">
                            Are you sure you want to permanently delete <strong>{selectedUserForDelete.name}</strong> ({selectedUserForDelete.email})?
                            <br /><br />
                            Their login access will be revoked immediately. Historical completed exams, submissions, and audit logs will remain preserved.
                        </div>
                        <div className="modal-dialog-actions">
                            <button 
                                className="google-btn google-btn-outlined" 
                                onClick={() => setSelectedUserForDelete(null)}
                                disabled={isUpdating}
                            >
                                Cancel
                            </button>
                            <button 
                                className="google-btn google-btn-danger" 
                                onClick={handleConfirmDelete}
                                disabled={isUpdating}
                            >
                                {isUpdating ? 'Deleting...' : 'Delete Account'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
