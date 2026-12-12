# Operation Blackout — Organiser Handover Manual

**Organisation:** Cyber Elites Club, Nawab Shah Alam Khan College of Engineering & Technology (NSAKCET)  
**Production URL:** https://operation-blackout-176.netlify.app  
**Organiser Dashboard:** https://operation-blackout-176.netlify.app/admin  
**Repository:** https://github.com/nayefsiddique-eng/operation-blackout  
**Audit Date:** 2026-12-12  

---

## 1. Project Overview
Operation Blackout is a 15-question cybersecurity assessment and breach-investigation web application built on static frontend assets (`public/`) and serverless Netlify Functions (`netlify/functions/`) backed by Netlify Blobs and SMTP email notifications.

## 2. Website User Guide
1. Open https://operation-blackout-176.netlify.app.
2. Click **TEAM REGISTRATION** to register a 3-member team (Unique Team Name + 3 distinct members with Full Name, Roll Number, Branch, and Year of Study).
3. Click **INITIATE INVESTIGATION** to complete all 15 questions, review answers, and submit once.

## 3. Team Registration Policy
- Exactly **3 distinct members** per team (no team leader designation).
- Unique Team Name (case-insensitive, whitespace-normalized).
- Order-independent 3-member duplicate detection (same 3 roll numbers cannot re-register under a different team name).
- One successful registration/submission per team; enforced server-side via atomic Netlify Blobs locks (`onlyIfNew: true`).

## 4. Organiser Dashboard Manual (`/admin`)
1. Navigate to https://operation-blackout-176.netlify.app/admin.
2. Authenticate using the configured `ADMIN_PASSWORD`.
3. Inspect registered team counts, participant counts, assessment submissions, average score (`/ 15`), and email delivery status (`ACCEPTED`, `FAILED`, `UNCONFIGURED`).
4. Click **Logout** when finished; logout clears the browser cookie and revokes the session `jti` on the server (in commit `563a931`).

## 5. Assessment Management & Scoring
- 15 multiple-choice questions (`0`–`15` points, 1 point each) evaluated strictly server-side in `netlify/functions/_lib/questions.mjs`.
- Answer keys are never exposed to `public/` or `/api/questions`.

## 6. CSV Export Instructions
- In `/admin`, click **Export Teams CSV** (`GET /api/admin/teams?format=csv`) or **Export Submissions CSV** (`GET /api/admin/submissions?format=csv`).
- All CSV cells are escaped against RFC-4180 delimiters and spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR).

## 7. Environment Variable Inventory (No Secret Values)
| Variable | Purpose | Required |
| :--- | :--- | :--- |
| `ADMIN_PASSWORD` | Organiser `/admin` login password | Yes |
| `ADMIN_SESSION_SECRET` | HMAC-SHA256 cookie signing secret (64-char hex) | Yes |
| `ORGANISER_EMAIL` | Destination inbox for submission reports (`operationblackoutfarheen@gmail.com`) | Yes |
| `EMAIL_FROM` | Sender header (`Operation Blackout <operationblackoutfarheen@gmail.com>`) | Yes |
| `SMTP_HOST` | SMTP server (`smtp.gmail.com`) | Yes (for SMTP) |
| `SMTP_PORT` | SMTP port (`587` STARTTLS or `465` TLS) | Yes (for SMTP) |
| `SMTP_USER` | SMTP username (`operationblackoutfarheen@gmail.com`) | Yes (for SMTP) |
| `SMTP_PASS` | Dedicated Gmail App Password (server-side secret only) | Yes (for SMTP) |

## 8. Secure Credential Configuration & SMTP Guide
Configure all secrets exclusively in **Netlify Dashboard → Site configuration → Environment variables** or via `npx netlify env:set <KEY> "<VALUE>"` from an authorised Netlify account. Never commit `.env` files or place credentials in `public/` or documentation.

## 9. Netlify Deployment & Data Backup/Restoration Instructions
1. Clone `https://github.com/nayefsiddique-eng/operation-blackout.git` and run `npm ci`.
2. Link to project `d4a5e0c4-618e-4be9-9805-1c08a6c23beb` (`npx netlify link --id d4a5e0c4-618e-4be9-9805-1c08a6c23beb`) using an authorised Netlify account.
3. Run `node tests/unit-security.mjs` and `node tests/team-registration.mjs`.
4. Deploy with `npx netlify deploy --prod`.
5. **Data Backup:** Export both **Teams CSV** and **Submissions CSV** from `/admin` before/after each event session. Genuine participant records (including any legacy duplicate roll-number records) are stored in Netlify Blobs (`operation-blackout-submissions`, `operation-blackout-teams`) and must not be deleted.

## 10. Maintenance & Emergency Troubleshooting Guide
- **Admin Login Returns 503:** `ADMIN_PASSWORD` is missing in Netlify environment variables.
- **Email Status `failed` (`535-5.7.8`):** Verify `SMTP_USER` matches the Google account that generated `SMTP_PASS` and redeploy after updating environment variables. Use **Recover Pending** in `/admin` to retry failed emails.
- **GitHub Push / Netlify Deploy `Forbidden`:** Ensure the local CLI is authenticated as the repository/site owner (`cla123` lacked deploy permission on `operation-blackout-176`).

## 11. Release Notes & Final Acceptance Checklist
- **Latest Commit (`563a931`):** Added fail-closed session secret check, server-side `jti` revocation on logout, atomic lock rollback on team persistence failure, bounded SMTP timeouts with auth-failure loop exit, and `COOP`/`CORP` security headers.
- **Checklist:** Secret scan clean (0 hits); `npm audit` clean (0 vulnerabilities); unit, concurrency (13/13), E2E, and 4-viewport Playwright QA passed; live `operation-blackout-176` endpoints verified (`200`/`401`/`404`/`405`).
