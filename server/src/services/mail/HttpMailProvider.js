const MailProvider = require('./MailProvider');

/**
 * HTTPS Mail Provider (Brevo / Resend over port 443)
 * Works reliably on cloud hosts like Render Free Tier where outbound SMTP ports (25/465/587) are blocked.
 */
class HttpMailProvider extends MailProvider {
    constructor() {
        super();
        this.brevoKey = process.env.BREVO_API_KEY?.trim() || '';
        this.resendKey = process.env.RESEND_API_KEY?.trim() || '';
    }

    async send({ to, subject, html, text }) {
        try {
            const rawFrom = process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || '';
            const plainText = text || html.replace(/<[^>]*>/g, '');

            if (this.brevoKey) {
                // Parse optional `"Name" <email@domain.com>` format for Brevo
                const match = rawFrom.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
                const senderEmail = (match ? match[2] : rawFrom).trim();
                const senderName = (match && match[1] ? match[1] : 'IntegrityFlow').trim();
                if (!senderEmail) {
                    throw new Error('MAIL_FROM (or SMTP_USER) must be set to your verified Brevo sender email');
                }

                const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
                    method: 'POST',
                    headers: {
                        'api-key': this.brevoKey,
                        'Content-Type': 'application/json',
                        'Accept': 'application/json'
                    },
                    body: JSON.stringify({
                        sender: { name: senderName, email: senderEmail },
                        to: [{ email: to }],
                        subject,
                        htmlContent: html,
                        textContent: plainText
                    }),
                    signal: AbortSignal.timeout(15000)
                });
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok) {
                    throw new Error(`Brevo API error (${resp.status}): ${data.message || JSON.stringify(data)}`);
                }
                return { success: true, messageId: data.messageId || 'brevo-ok' };
            }

            if (this.resendKey) {
                const from = rawFrom || 'IntegrityFlow <onboarding@resend.dev>';
                const resp = await fetch('https://api.resend.com/emails', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${this.resendKey}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        from,
                        to: [to],
                        subject,
                        html,
                        text: plainText
                    }),
                    signal: AbortSignal.timeout(15000)
                });
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok) {
                    throw new Error(`Resend API error (${resp.status}): ${data.message || JSON.stringify(data)}`);
                }
                return { success: true, messageId: data.id || 'resend-ok' };
            }

            throw new Error('No HTTPS email API key configured');
        } catch (err) {
            console.error('[MAIL] HTTPS mail delivery failed:', err.message);
            return { success: false, error: err.message };
        }
    }
}

module.exports = HttpMailProvider;
