const requireEmailVerification = require('../utils/emailVerification');
const { verifyAccessToken } = require('../utils/tokens');
const Teacher = require('../models/Teacher');

/**
 * Middleware to require and verify JWT Bearer access token
 */
async function requireAuth(req, res, next) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
        }

        const token = authHeader.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'Authentication required. Token is missing.' });
        }

        let decoded;
        try {
            decoded = verifyAccessToken(token);
        } catch (jwtErr) {
            if (jwtErr.name === 'TokenExpiredError') {
                return res.status(401).json({ error: 'Access token expired', code: 'TOKEN_EXPIRED' });
            }
            return res.status(401).json({ error: 'Invalid access token', code: 'INVALID_TOKEN' });
        }

        const teacher = await Teacher.findById(decoded.teacherId);
        if (!teacher) return res.status(401).json({ error: 'Account no longer exists' });
        if (requireEmailVerification.needsVerification(teacher)) return res.status(403).json({ error: 'Email verification required', code: 'EMAIL_VERIFICATION_REQUIRED' });
        req.teacher = {
            teacherId: teacher._id.toString(),
            email: teacher.email,
            role: teacher.role
        };

        next();
    } catch (err) {
        console.error('requireAuth error:', err);
        return res.status(500).json({ error: 'Authentication failed' });
    }
}

function isAdminRole(role) {
    return role === 'admin' || role === 'super_admin';
}

function isSuperAdminRole(role) {
    return role === 'super_admin';
}

/**
 * Middleware factory to enforce specific roles (e.g., 'super_admin', 'admin', 'teacher')
 * Note: 'super_admin' automatically satisfies 'admin' role checks.
 * Must be used after requireAuth
 * @param  {...string} roles Allowed roles
 */
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.teacher) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const userRole = req.teacher.role;
        const allowed = roles.includes(userRole) || (userRole === 'super_admin' && roles.includes('admin'));
        if (!allowed) {
            return res.status(403).json({ error: 'Forbidden: Insufficient privileges' });
        }

        next();
    };
}

module.exports = {
    requireAuth,
    requireRole,
    isAdminRole,
    isSuperAdminRole
};
