# Deployment Guide — Operation Blackout

## Hosting Platform
- **Provider:** Netlify (`operation-blackout-176`)
- **Project ID:** `d4a5e0c4-618e-4be9-9805-1c08a6c23beb`
- **Production URL:** `https://operation-blackout-176.netlify.app`
- **Build & Routing Config:** `netlify.toml`

## Environment Variables
Configure these in **Netlify Dashboard -> Site configuration -> Environment variables** (or via `netlify env:set`):

| Variable | Required | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | Yes | Organiser login password for `/admin` |
| `ADMIN_SESSION_SECRET` | Yes | 64-char hex secret for HMAC-SHA256 session cookies |
| `ORGANISER_EMAIL` | Yes | Recipient email (`operationblackoutfarheen@gmail.com`) |
| `RESEND_API_KEY` | One email provider required | Resend API key for automated email delivery |
| `EMAIL_FROM` | Recommended | Verified sender address (e.g. `Operation Blackout <onboarding@resend.dev>`) |
| `BREVO_API_KEY` | Alternative | Brevo transactional API key |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Alternative | Authenticated SMTP credentials |

## Deploying Updates
```bash
netlify deploy --prod --message "Update description"
```
Verify `/api/health` returns HTTP `200` after deployment.
