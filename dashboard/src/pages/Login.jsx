import React, { useState } from 'react';
import { Shield, Mail, Lock, AlertCircle, ArrowRight, Download, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import GoogleSignInButton from '../components/GoogleSignInButton';
import './Auth.css';
import { validEmail } from '../utils/inputValidation';

export default function Login({ onNavigate }) {
    const { login, demoLogin } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isDemoSubmitting, setIsDemoSubmitting] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isSubmitting || isDemoSubmitting) return;
        setError('');

        if (!email.trim() || !password) {
            setError('Please enter both email and password');
            return;
        }
        if (!validEmail(email)) {
            setError('Enter a valid email address, for example teacher@university.edu');
            return;
        }

        setIsSubmitting(true);
        try {
            await login(email.trim().toLowerCase(), password);
        } catch (err) {
            setError(err.message || 'Invalid email or password');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDemoAdminLogin = async () => {
        if (isSubmitting || isDemoSubmitting) return;
        setError('');
        setIsDemoSubmitting(true);
        try {
            await demoLogin('admin');
        } catch (err) {
            setError(err.message || 'Failed to authenticate demo admin account');
        } finally {
            setIsDemoSubmitting(false);
        }
    };

    return (
        <div className="auth-wrapper">
            <div className="auth-card" style={{ borderTop: '4px solid var(--primary)' }}>
                <div className="auth-brand" style={{ marginBottom: '22px' }}>
                    <div className="auth-brand-logo" style={{ boxShadow: '0 8px 20px rgba(31, 81, 214, 0.22)' }}>
                        <Shield size={26} />
                    </div>
                    <h1 className="auth-brand-title" style={{ letterSpacing: '-0.02em' }}>IntegrityFlow</h1>
                    <p className="auth-brand-subtitle">Examiner &amp; Administration Portal</p>
                </div>

                {error && (
                    <div className="auth-error-banner" role="alert" style={{ marginBottom: 18 }}>
                        <AlertCircle size={18} style={{ flexShrink: 0 }} />
                        <span>{error}</span>
                    </div>
                )}

                <form className="auth-form" onSubmit={handleSubmit}>
                    <div className="auth-field-group">
                        <label className="auth-label" htmlFor="login-email">Email Address</label>
                        <div className="auth-input-container">
                            <Mail size={16} className="auth-input-icon" />
                            <input
                                id="login-email"
                                maxLength={254}
                                type="email"
                                className={`auth-input ${error ? 'has-error' : ''}`}
                                placeholder="teacher@university.edu"
                                value={email}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    if (error) setError('');
                                }}
                                required
                                autoComplete="email"
                                disabled={isSubmitting}
                            />
                        </div>
                    </div>

                    <div className="auth-field-group">
                        <label className="auth-label" htmlFor="login-password">Password</label>
                        <div className="auth-input-container" style={{ position: 'relative' }}>
                            <Lock size={16} className="auth-input-icon" />
                            <input
                                id="login-password"
                                type={showPassword ? 'text' : 'password'}
                                className={`auth-input ${error ? 'has-error' : ''}`}
                                style={{ paddingRight: '40px' }}
                                placeholder="Enter your password"
                                value={password}
                                onChange={(e) => {
                                    setPassword(e.target.value);
                                    if (error) setError('');
                                }}
                                required
                                autoComplete="current-password"
                                disabled={isSubmitting}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(v => !v)}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                style={{
                                    position: 'absolute',
                                    right: '10px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: 'none',
                                    border: 'none',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                    padding: '4px',
                                    display: 'flex',
                                    alignItems: 'center'
                                }}
                            >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                    </div>

                    <div className="auth-actions-row">
                        <button type="button" className="auth-link" onClick={() => onNavigate('verify-email')}>Verify email / resend</button>
                        <button
                            type="button"
                            className="auth-link"
                            onClick={() => onNavigate && onNavigate('forgot-password')}
                            disabled={isSubmitting}
                        >
                            Forgot password?
                        </button>
                    </div>

                    <button
                        type="submit"
                        className="auth-submit-btn"
                        disabled={isSubmitting}
                    >
                        {isSubmitting ? (
                            <span className="auth-spinner"></span>
                        ) : (
                            <>
                                <span>Sign In</span>
                                <ArrowRight size={16} />
                            </>
                        )}
                    </button>
                </form>

                <GoogleSignInButton
                    text="signin_with"
                    dividerLabel="or continue with Google"
                    disabled={isSubmitting || isDemoSubmitting}
                    onError={(msg) => setError(msg)}
                />

                {import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true' && (
                    <>
                        <div className="auth-divider">or quick evaluation</div>
                        <button
                            type="button"
                            className="auth-demo-btn"
                            onClick={handleDemoAdminLogin}
                            disabled={isSubmitting || isDemoSubmitting}
                            style={{ width: '100%', margin: 0, justifyContent: 'center' }}
                        >
                            {isDemoSubmitting ? (
                                <span className="auth-spinner dark" style={{ width: 14, height: 14, borderWidth: 2 }}></span>
                            ) : (
                                <>
                                    <Shield size={14} style={{ color: 'var(--primary)' }} />
                                    <span>Demo Admin</span>
                                </>
                            )}
                        </button>
                    </>
                )}

                <div className="auth-footer-nav" style={{ marginTop: '18px' }}>
                    <span>Don't have an account?</span>
                    <button
                        type="button"
                        className="auth-link"
                        onClick={() => onNavigate && onNavigate('signup')}
                    >
                        Create Account
                    </button>
                </div>

                <div style={{
                    marginTop: '14px',
                    paddingTop: '14px',
                    borderTop: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px'
                }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        Taking an exam?
                    </span>
                    <a
                        href="https://github.com/RaoUmair55/BS_FYP-Project/releases/latest"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '12px',
                            fontWeight: 600,
                            color: 'var(--primary)',
                            textDecoration: 'none',
                            padding: '5px 10px',
                            borderRadius: '8px',
                            background: 'var(--primary-soft)'
                        }}
                    >
                        <Download size={13} />
                        <span>Download Candidate App</span>
                    </a>
                </div>
            </div>
        </div>
    );
}
