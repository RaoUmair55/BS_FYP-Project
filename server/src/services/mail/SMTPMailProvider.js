const nodemailer = require('nodemailer');
const MailProvider = require('./MailProvider');

class SMTPMailProvider extends MailProvider {
    constructor() {
        super();
        const smtpPass = process.env.SMTP_PASSWORD || process.env.SMTP_PASS;
        this.transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
            requireTLS: !(process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465),
            auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: smtpPass } : undefined,
            connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000
        });
    }
    async send({ to, subject, html, text }) {
        try {
            const fromAddress = process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER;
            if (!fromAddress) throw new Error('MAIL_FROM (or SMTP_FROM / SMTP_USER) is required for SMTP delivery');
            const result = await this.transporter.sendMail({ from: fromAddress, to, subject, html, text: text || html.replace(/<[^>]*>/g, '') });
            if (!result.accepted?.length) throw new Error('SMTP server did not accept the recipient');
            return { success: true, messageId: result.messageId };
        } catch (err) {
            console.error('[MAIL] SMTP send failed:', err.message);
            return { success: false, error: err.message };
        }
    }
}
module.exports = SMTPMailProvider;
