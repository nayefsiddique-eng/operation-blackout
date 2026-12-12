# Email Configuration Guide — Operation Blackout

Every confirmed submission automatically attempts to send a structured evaluation report to `operationblackoutfarheen@gmail.com` with subject:
`[OPERATION BLACKOUT] Assessment Submission | <Full Name> | <Roll Number>`

Submissions are persisted to **Netlify Blobs** *before* email delivery is attempted, so email provider downtime or unconfigured credentials never cause lost participant responses.

## Supported Providers (Configure One)

### Option 1: Resend (Recommended)
1. Create a free Resend account at https://resend.com and generate an API key.
2. Set in Netlify:
   ```bash
   netlify env:set RESEND_API_KEY "re_your_api_key"
   netlify env:set EMAIL_FROM "Operation Blackout <onboarding@resend.dev>"
   ```
3. Redeploy (`netlify deploy --prod`) so functions pick up the new environment variables.

### Option 2: Authenticated SMTP (Gmail App Password)
1. Enable 2-Step Verification on `operationblackoutfarheen@gmail.com` and create an App Password.
2. Set in Netlify:
   ```bash
   netlify env:set SMTP_HOST "smtp.gmail.com"
   netlify env:set SMTP_PORT "587"
   netlify env:set SMTP_USER "operationblackoutfarheen@gmail.com"
   netlify env:set SMTP_PASS "your-16-char-app-password"
   netlify env:set EMAIL_FROM "operationblackoutfarheen@gmail.com"
   ```
3. Redeploy (`netlify deploy --prod`).

### Option 3: Brevo
Set `BREVO_API_KEY` and `EMAIL_FROM`, then redeploy.

## Delivery Status Tracking & Retries
- `accepted`: Provider API/SMTP accepted the message and returned a message ID.
- `failed`: Transport failed after 3 automatic retry attempts; error stored in `emailError`.
- `unconfigured`: No email provider env var was set at submission time.
- **Manual Retry:** Organisers can log into `/admin` and click **Retry Email** on any `unconfigured` or `failed` record once credentials are configured.
