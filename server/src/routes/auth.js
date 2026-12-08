const requireEmailVerification = require('../utils/emailVerification');
const sendVerificationEmail = require('../utils/sendVerificationEmail');
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { nameSchema, emailSchema, passwordSchema } = require('../utils/inputValidation');

const Teacher = require('../models/Teacher');
const RefreshToken = require('../models/RefreshToken');
const AuthAuditLog = require('../models/AuthAuditLog');
const mailService = require('../services/mail');
const { generateAccessToken, generateMediaToken, generateRefreshToken, hashToken } = require('../utils/tokens');
const { verifyGoogleIdToken } = require('../utils/googleAuth');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// -------------------------------------------------------------
// Rate Limiters
// -------------------------------------------------------------

// /auth/login: max 10 attempts per 15 min per IP
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts from this IP. Please try again after 15 minutes.' }
});

// /auth/google: max 20 attempts per 15 min per IP
const googleLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many Google sign-in attempts from this IP. Please try again after 15 minutes.' }
});

// /auth/forgot-password: max 5 requests per hour per IP
const forgotPasswordLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many password reset requests from this IP. Please try again later.' }
});

// -------------------------------------------------------------
// Validation Schemas (Zod)
// -------------------------------------------------------------

const signupSchema = z.object({
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
    role: z.enum(['teacher', 'admin']).optional()
});

const loginSchema = z.object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required')
});

const resetPasswordSchema = z.object({
    token: z.string().min(1, 'Reset token is required'),
    newPassword: passwordSchema
});

// -------------------------------------------------------------
// Helper: Cookie options
// -------------------------------------------------------------
const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_MAX_AGE = 14 * 24 * 60 * 60 * 1000; // 14 days

function getCookieOptions() {
    const isProd = process.env.NODE_ENV === 'production';
    return {
        httpOnly: true,
        secure: isProd,
        // Cross-origin HTTPS deploys (e.g. Vercel dashboard -> Render API) require SameSite=None + Secure.
        sameSite: isProd ? 'none' : 'strict',
        maxAge: REFRESH_COOKIE_MAX_AGE
    };
}

function getClearCookieOptions() {
    const isProd = process.env.NODE_ENV === 'production';
    return {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? 'none' : 'strict'
    };
}

// -------------------------------------------------------------
// Routes
// -------------------------------------------------------------

/**
 * POST /auth/signup
 */
router.post('/signup', async (req, res) => {
    try {
        const validation = signupSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                error: 'Validation failed',
                details: validation.error.issues.map(e => e.message)
            });
        }

        const { name, email, password, role } = validation.data;
        const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';

        // Check if teacher email already exists
        const existingTeacher = await Teacher.findOne({ email });
        if (existingTeacher) {
            return res.status(409).json({ error: 'Email is already registered' });
        }

        // Hash password with bcrypt (12 rounds)
        const passwordHash = await bcrypt.hash(password, 12);

        // Public registration always assigns default role 'teacher'
        const newTeacher = new Teacher({
            name,
            email,
            passwordHash,
            role: 'teacher',
            emailVerified: false,
            emailVerificationRequired: true,
            failedLoginAttempts: 0
        });

        const savedTeacher = await newTeacher.save();

        // Log audit event
        await AuthAuditLog.create({
            teacherId: savedTeacher._id,
            email: savedTeacher.email,
            event: 'signup',
            ipAddress
        });

        if (requireEmailVerification()) {
            let verificationEmailSent = false;
            try { await sendVerificationEmail(savedTeacher); verificationEmailSent = true; }
            catch (error) { console.error('Signup verification delivery failed:', error.message); }
            return res.status(201).json({ verificationRequired: true, verificationEmailSent,
                message: verificationEmailSent
                    ? 'Account created! A verification email has been sent to your inbox — click the verification link in the email before signing in.'
                    : 'Account created, but email delivery failed. Please resend the verification email.' });
        }

        // Verification disabled: retain the existing immediate-login flow.
        const accessToken = generateAccessToken(savedTeacher);
        const mediaToken = generateMediaToken(savedTeacher);
        const { token: rawRefreshToken, tokenHash } = generateRefreshToken();
        const expiresAt = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE);

        await RefreshToken.create({
            teacherId: savedTeacher._id,
            tokenHash,
            expiresAt
        });

        res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getCookieOptions());

        return res.status(201).json({
            message: 'Teacher registered successfully',
            accessToken,
            mediaToken,
            teacher: {
                id: savedTeacher._id,
                name: savedTeacher.name,
                email: savedTeacher.email,
                role: savedTeacher.role,
                emailVerified: savedTeacher.emailVerified,
                createdAt: savedTeacher.createdAt
            }
        });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: 'Email is already registered' });
        console.error('Signup error:', err);
        return res.status(500).json({ error: 'Registration failed', details: err.message });
    }
});

/**
 * POST /auth/login
 */
router.post('/login', loginLimiter, async (req, res) => {
    const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    const genericErrorMessage = 'Invalid email or password';

    try {
        const validation = loginSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                error: 'Validation failed',
                details: validation.error.issues.map(e => e.message)
            });
        }

        const { email, password } = validation.data;

        // Find teacher by email
        const teacher = await Teacher.findOne({ email });
        if (!teacher) {
            await AuthAuditLog.create({
                teacherId: null,
                email,
                event: 'login_failed',
                ipAddress
            });
            return res.status(401).json({ error: genericErrorMessage });
        }

        // Check account lockout
        if (teacher.lockedUntil && new Date(teacher.lockedUntil) > new Date()) {
            return res.status(401).json({ error: genericErrorMessage });
        }

        // Guard accounts created solely via Google SSO (no local password set yet)
        if (!teacher.passwordHash) {
            await AuthAuditLog.create({
                teacherId: teacher._id,
                email: teacher.email,
                event: 'login_failed',
                ipAddress
            });
            return res.status(401).json({ error: 'This account uses Google Sign-In. Please continue with Google or reset your password.' });
        }

        // Verify password
        const isMatch = await bcrypt.compare(password, teacher.passwordHash);
        if (!isMatch) {
            teacher.failedLoginAttempts = (teacher.failedLoginAttempts || 0) + 1;

            if (teacher.failedLoginAttempts >= 5) {
                teacher.lockedUntil = new Date(Date.now() + 15 * 60 * 1000); // 15-minute lockout
                await teacher.save();

                await AuthAuditLog.create({
                    teacherId: teacher._id,
                    email: teacher.email,
                    event: 'account_locked',
                    ipAddress
                });
            } else {
                await teacher.save();

                await AuthAuditLog.create({
                    teacherId: teacher._id,
                    email: teacher.email,
                    event: 'login_failed',
                    ipAddress
                });
            }

            return res.status(401).json({ error: genericErrorMessage });
        }

        if (requireEmailVerification.needsVerification(teacher)) return res.status(403).json({ error: 'Verify your email before signing in.', code: 'EMAIL_VERIFICATION_REQUIRED' });

        // On successful login: reset failed attempts & lockout
        teacher.failedLoginAttempts = 0;
        teacher.lockedUntil = null;
        await teacher.save();

        // Generate tokens
        const accessToken = generateAccessToken(teacher);
        const mediaToken = generateMediaToken(teacher);
        const { token: rawRefreshToken, tokenHash } = generateRefreshToken();
        const expiresAt = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE);

        await RefreshToken.create({
            teacherId: teacher._id,
            tokenHash,
            expiresAt
        });

        // Set refresh token in httpOnly cookie
        res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getCookieOptions());

        await AuthAuditLog.create({
            teacherId: teacher._id,
            email: teacher.email,
            event: 'login_success',
            ipAddress
        });

        return res.json({
            message: 'Login successful',
            accessToken,
            mediaToken,
            teacher: {
                id: teacher._id,
                name: teacher.name,
                email: teacher.email,
                role: teacher.role,
                emailVerified: teacher.emailVerified
            }
        });
    } catch (err) {
        console.error('Login error:', err);
        return res.status(500).json({ error: 'Login failed', details: err.message });
    }
});

/**
 * POST /auth/refresh
 * Reads refresh token from httpOnly cookie, validates, and rotates token
 */
router.post('/refresh', async (req, res) => {
    try {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
        if (!rawRefreshToken) {
            return res.status(401).json({ error: 'Refresh token not found' });
        }

        const tokenHash = hashToken(rawRefreshToken);
        const storedToken = await RefreshToken.findOne({ tokenHash });

        if (!storedToken || storedToken.revoked || new Date(storedToken.expiresAt) < new Date()) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
            return res.status(401).json({ error: 'Invalid, expired, or revoked refresh token' });
        }

        const teacher = await Teacher.findById(storedToken.teacherId);
        if (!teacher) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
            return res.status(401).json({ error: 'Teacher not found' });
        }

        if (requireEmailVerification.needsVerification(teacher)) {
            res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
            return res.status(403).json({ error: 'Verify your email before signing in.', code: 'EMAIL_VERIFICATION_REQUIRED' });
        }

        // Rotate Refresh Token: Revoke old token
        storedToken.revoked = true;
        await storedToken.save();

        // Generate new access + media + refresh token
        const newAccessToken = generateAccessToken(teacher);
        const newMediaToken = generateMediaToken(teacher);
        const { token: newRawRefreshToken, tokenHash: newTokenHash } = generateRefreshToken();
        const expiresAt = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE);

        await RefreshToken.create({
            teacherId: teacher._id,
            tokenHash: newTokenHash,
            expiresAt
        });

        res.cookie(REFRESH_COOKIE_NAME, newRawRefreshToken, getCookieOptions());

        return res.json({
            accessToken: newAccessToken,
            mediaToken: newMediaToken
        });
    } catch (err) {
        console.error('Refresh token error:', err);
        return res.status(500).json({ error: 'Token refresh failed' });
    }
});

/**
 * POST /auth/logout
 */
router.post('/logout', async (req, res) => {
    try {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
        const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';

        if (rawRefreshToken) {
            const tokenHash = hashToken(rawRefreshToken);
            const storedToken = await RefreshToken.findOne({ tokenHash });

            if (storedToken) {
                storedToken.revoked = true;
                await storedToken.save();

                const teacher = await Teacher.findById(storedToken.teacherId);
                await AuthAuditLog.create({
                    teacherId: storedToken.teacherId,
                    email: teacher ? teacher.email : 'unknown',
                    event: 'logout',
                    ipAddress
                });
            }
        }

        res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
        return res.json({ message: 'Logged out successfully' });
    } catch (err) {
        console.error('Logout error:', err);
        return res.status(500).json({ error: 'Logout failed' });
    }
});

/**
 * POST /auth/forgot-password
 */
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
    const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    const genericSuccessResponse = {
        message: 'If an account with that email exists, a password reset link has been sent.'
    };

    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ error: 'Email is required' });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const teacher = await Teacher.findOne({ email: normalizedEmail });

        if (teacher) {
            const resetSecret = process.env.RESET_TOKEN_SECRET;
            if (!resetSecret) throw new Error('RESET_TOKEN_SECRET is required');
            const jti = randomUUID();
            const resetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
            teacher.passwordResetTokenHash = hashToken(jti);
            teacher.passwordResetExpiresAt = resetExpiresAt;
            await teacher.save();

            const resetToken = jwt.sign(
                { teacherId: teacher._id.toString(), email: teacher.email, type: 'password_reset', jti },
                resetSecret,
                { expiresIn: '30m' }
            );

            const primaryDashboardUrl = (process.env.DASHBOARD_URL || 'http://localhost:5173')
                .split(',')[0].trim().replace(/\/+$/, '');
            const resetLink = `${primaryDashboardUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;
            const mailResult = await mailService.send({
                to: teacher.email,
                subject: 'Reset your IntegrityFlow password',
                html: `<p>Use this link within 30 minutes to reset your password:</p><p><a href="${resetLink}">Reset password</a></p>`
            });
            if (!mailResult.success) console.error('[AUTH] Password reset email failed:', mailResult.error);

            await AuthAuditLog.create({
                teacherId: teacher._id,
                email: teacher.email,
                event: 'password_reset_requested',
                ipAddress
            });
        }

        // Return same message regardless of whether email exists to prevent enumeration
        return res.json(genericSuccessResponse);
    } catch (err) {
        console.error('Forgot password error:', err);
        return res.status(500).json({ error: 'Failed to process password reset request' });
    }
});

/**
 * POST /auth/reset-password
 */
router.post('/reset-password', async (req, res) => {
    const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';

    try {
        const validation = resetPasswordSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                error: 'Validation failed',
                details: validation.error.issues.map(e => e.message)
            });
        }

        const { token, newPassword } = validation.data;
        const resetSecret = process.env.RESET_TOKEN_SECRET;
        if (!resetSecret) throw new Error('RESET_TOKEN_SECRET is required');

        let decoded;
        try {
            decoded = jwt.verify(token, resetSecret);
        } catch (jwtErr) {
            return res.status(400).json({ error: 'Invalid or expired password reset token' });
        }

        if (decoded.type !== 'password_reset' || !decoded.teacherId || !decoded.jti) {
            return res.status(400).json({ error: 'Invalid reset token payload' });
        }

        // Hash new password and atomically consume the single-use reset token
        const newPasswordHash = await bcrypt.hash(newPassword, 12);
        const teacher = await Teacher.findOneAndUpdate(
            {
                _id: decoded.teacherId,
                passwordResetTokenHash: hashToken(decoded.jti),
                passwordResetExpiresAt: { $gt: new Date() }
            },
            {
                $set: {
                    passwordHash: newPasswordHash,
                    failedLoginAttempts: 0,
                    lockedUntil: null,
                    passwordResetTokenHash: null,
                    passwordResetExpiresAt: null
                },
                $addToSet: {
                    authProviders: 'local'
                }
            },
            { new: true }
        );
        if (!teacher) {
            return res.status(400).json({ error: 'Password reset token has already been used or expired' });
        }

        // Revoke ALL existing refresh tokens for this teacher (forces re-login everywhere)
        await RefreshToken.updateMany(
            { teacherId: teacher._id, revoked: false },
            { $set: { revoked: true } }
        );

        await AuthAuditLog.create({
            teacherId: teacher._id,
            email: teacher.email,
            event: 'password_reset_completed',
            ipAddress
        });

        return res.json({ message: 'Password has been successfully reset. Please log in with your new password.' });
    } catch (err) {
        console.error('Reset password error:', err);
        return res.status(500).json({ error: 'Failed to reset password' });
    }
});

/**
 * GET /auth/providers
 * Public capability discovery so the dashboard enables Google Sign-In cleanly when configured.
 */
router.get('/providers', (_req, res) => {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    return res.json({
        googleEnabled: Boolean(clientId),
        googleClientId: clientId || null
    });
});

/**
 * POST /auth/google
 * Verifies a Google Identity Services ID token, safely links an existing verified
 * examiner account (preserving its role) or registers a new 'teacher' account,
 * and issues standard access + media + HttpOnly refresh tokens.
 */
router.post('/google', googleLoginLimiter, async (req, res) => {
    const ipAddress = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    if (!googleClientId) {
        return res.status(503).json({ error: 'Google Sign-In is not configured on this server.' });
    }

    const credential = req.body?.credential;
    if (typeof credential !== 'string' || !credential.trim()) {
        return res.status(400).json({ error: 'Google credential token is required.' });
    }

    try {
        const verifier = req.app?.locals?.verifyGoogleIdToken || verifyGoogleIdToken;
        const profile = await verifier(credential.trim(), googleClientId);

        if (!profile.emailVerified) {
            return res.status(403).json({
                error: 'Your Google account email is not verified. Verify your Google email before signing in.'
            });
        }

        let teacher = await Teacher.findOne({ googleId: profile.sub });
        let isNewAccount = false;
        let linkedExistingAccount = false;

        if (!teacher) {
            const existingByEmail = await Teacher.findOne({ email: profile.email });
            if (existingByEmail) {
                if (existingByEmail.googleId && existingByEmail.googleId !== profile.sub) {
                    return res.status(409).json({
                        error: 'This email is already linked to a different Google account.'
                    });
                }
                // Safely link existing account without duplicating and preserving its existing role
                existingByEmail.googleId = profile.sub;
                const providers = new Set(Array.isArray(existingByEmail.authProviders) ? existingByEmail.authProviders : ['local']);
                providers.add('google');
                existingByEmail.authProviders = [...providers];
                existingByEmail.emailVerified = true;
                existingByEmail.emailVerificationRequired = false;
                if (profile.picture && !existingByEmail.avatarUrl) {
                    existingByEmail.avatarUrl = profile.picture;
                }
                teacher = existingByEmail;
                linkedExistingAccount = true;
            } else {
                // Sanitize display name fallback if Google profile name is absent/short
                const fallbackName = profile.email.split('@')[0].replace(/[^a-zA-Z .'-]/g, ' ').trim() || 'Examiner';
                const displayName = (profile.name && profile.name.length >= 2) ? profile.name.slice(0, 100) : fallbackName;

                teacher = new Teacher({
                    name: displayName,
                    email: profile.email,
                    passwordHash: null,
                    googleId: profile.sub,
                    authProviders: ['google'],
                    avatarUrl: profile.picture || null,
                    role: 'teacher', // Public SSO registration always defaults to 'teacher'
                    emailVerified: true,
                    emailVerificationRequired: false,
                    failedLoginAttempts: 0
                });
                isNewAccount = true;
            }
        }

        if (teacher.lockedUntil && new Date(teacher.lockedUntil) > new Date()) {
            return res.status(401).json({ error: 'Account is temporarily locked. Please try again later.' });
        }

        if (requireEmailVerification.needsVerification(teacher)) {
            return res.status(403).json({
                error: 'Verify your email before signing in.',
                code: 'EMAIL_VERIFICATION_REQUIRED'
            });
        }

        teacher.failedLoginAttempts = 0;
        teacher.lockedUntil = null;
        if (profile.picture && !teacher.avatarUrl) {
            teacher.avatarUrl = profile.picture;
        }
        await teacher.save();

        const accessToken = generateAccessToken(teacher);
        const mediaToken = generateMediaToken(teacher);
        const { token: rawRefreshToken, tokenHash } = generateRefreshToken();
        const expiresAt = new Date(Date.now() + REFRESH_COOKIE_MAX_AGE);

        await RefreshToken.create({
            teacherId: teacher._id,
            tokenHash,
            expiresAt
        });

        res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getCookieOptions());

        if (isNewAccount) {
            await AuthAuditLog.create({
                teacherId: teacher._id,
                email: teacher.email,
                event: 'google_signup',
                ipAddress
            });
        } else if (linkedExistingAccount) {
            await AuthAuditLog.create({
                teacherId: teacher._id,
                email: teacher.email,
                event: 'google_linked',
                ipAddress
            });
        }

        await AuthAuditLog.create({
            teacherId: teacher._id,
            email: teacher.email,
            event: 'google_login',
            ipAddress
        });

        return res.status(isNewAccount ? 201 : 200).json({
            message: isNewAccount ? 'Google account registered successfully' : 'Google sign-in successful',
            accessToken,
            mediaToken,
            linkedExistingAccount,
            teacher: {
                id: teacher._id,
                name: teacher.name,
                email: teacher.email,
                role: teacher.role,
                emailVerified: teacher.emailVerified,
                avatarUrl: teacher.avatarUrl || null,
                authProviders: teacher.authProviders || ['google']
            }
        });
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json({ error: 'Account already linked. Please try signing in again.' });
        }
        const status = err.statusCode || 500;
        if (status >= 500) console.error('Google sign-in error:', err);
        return res.status(status).json({ error: err.message || 'Google sign-in failed' });
    }
});

/**
 * GET /auth/me
 */
router.get('/me', requireAuth, async (req, res) => {
    try {
        const teacher = await Teacher.findById(req.teacher.teacherId).select('-passwordHash');
        if (!teacher) {
            return res.status(404).json({ error: 'Teacher not found' });
        }

        return res.json({
            teacher: {
                id: teacher._id,
                name: teacher.name,
                email: teacher.email,
                role: teacher.role,
                emailVerified: teacher.emailVerified,
                createdAt: teacher.createdAt
            }
        });
    } catch (err) {
        console.error('Get me error:', err);
        return res.status(500).json({ error: 'Failed to fetch current user' });
    }
});

module.exports = router;
