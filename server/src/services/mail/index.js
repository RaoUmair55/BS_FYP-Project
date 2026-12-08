const EtherealMailProvider = require('./EtherealMailProvider');
const SMTPMailProvider = require('./SMTPMailProvider');
const HttpMailProvider = require('./HttpMailProvider');

// Prefer HTTPS email API (Brevo/Resend over port 443 — never blocked on Render Free Tier),
// then SMTP (for local/paid hosts), then Ethereal dev preview.
const useHttpApi = Boolean(process.env.BREVO_API_KEY?.trim() || process.env.RESEND_API_KEY?.trim());
const useSMTP = Boolean(process.env.SMTP_HOST?.trim());

if (useHttpApi) {
    console.log(`[MAIL] HTTPS API delivery enabled (${process.env.BREVO_API_KEY ? 'Brevo' : 'Resend'})`);
    module.exports = new HttpMailProvider();
} else if (useSMTP) {
    console.log('[MAIL] SMTP delivery enabled');
    module.exports = new SMTPMailProvider();
} else {
    console.log('[MAIL] Ethereal preview mode: SMTP_HOST is not configured; emails will not reach inboxes');
    module.exports = new EtherealMailProvider();
}
