const bcrypt = require('bcrypt');
const Teacher = require('../models/Teacher');

/**
 * Seeds or updates the initial Super Administrator from environment variables.
 * Safe to run on every startup (idempotent).
 */
async function seedAdmin() {
    try {
        const rawEmail = process.env.SUPER_ADMIN_EMAIL || process.env.ADMIN_EMAIL;
        if (!rawEmail || !process.env.ADMIN_PASSWORD) {
            console.warn('[BootstrapAdmin] ADMIN_EMAIL (or SUPER_ADMIN_EMAIL) and ADMIN_PASSWORD are required to seed the Super Administrator.');
            return;
        }
        const adminEmail = rawEmail.toLowerCase().trim();
        const adminPassword = process.env.ADMIN_PASSWORD;
        const adminName = process.env.ADMIN_NAME || 'System Administrator';

        let adminUser = await Teacher.findOne({ email: adminEmail });

        if (!adminUser) {
            const passwordHash = await bcrypt.hash(adminPassword, 12);
            adminUser = new Teacher({
                name: adminName,
                email: adminEmail,
                passwordHash,
                role: 'super_admin',
                emailVerified: true
            });
            await adminUser.save();
            console.log(`[BootstrapAdmin] Created initial Super Administrator: ${adminEmail}`);
        } else {
            if (adminUser.role !== 'super_admin') {
                adminUser.role = 'super_admin';
                adminUser.emailVerified = true;
                await adminUser.save();
                console.log(`[BootstrapAdmin] Promoted root account ${adminEmail} to super_admin role.`);
            }
        }
    } catch (err) {
        console.error('[BootstrapAdmin] Failed to seed initial Super Administrator:', err.message);
    }
}

module.exports = seedAdmin;
