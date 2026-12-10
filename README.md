# OPERATION BLACKOUT — University Breach Investigation

Official web application for **Operation Blackout**, organised by the **Cyber Elites Club** of **Nawab Shah Alam Khan College of Engineering and Technology (NSAKCET)**.

## Live Production URLs
- **Participant Portal:** `https://operation-blackout-176.netlify.app`
- **Organiser Dashboard:** `https://operation-blackout-176.netlify.app/admin`
- **Repository:** `https://github.com/nayefsiddique-eng/operation-blackout`

## Architecture Overview
- **Frontend (`public/`):** Lightweight, zero-framework HTML/CSS/JS matching the official Operation Blackout poster (`#080808`, `#171717`, `#750D16`, `#B91C2C`, `#F0E7D5`, `#A5A5A5`, `#D4AF37`).
- **Serverless Backend (`netlify/functions/`):**
  - `questions.mjs` (`/api/questions`): Serves the 15 assessment questions without exposing the answer key.
  - `submit.mjs` (`/api/submit`): Validates participant fields & 15 answers, enforces IP rate limiting and idempotency, calculates scores strictly server-side, persists to Netlify Blobs, and dispatches automated email reports.
  - `admin-auth.mjs` (`/api/admin/auth`): Timing-safe password verification issuing HMAC-SHA256 signed `HttpOnly` session cookies.
  - `admin-submissions.mjs` (`/api/admin/submissions`): Authenticated organiser API for viewing submissions, inspecting 15-question breakdowns, retrying emails, and exporting RFC-4180 CSVs.
  - `health.mjs` (`/api/health`): Public service health check.
- **Persistent Storage:** `@netlify/blobs` (`operation-blackout-submissions` and `operation-blackout-ratelimit` stores).

## Local Development
1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, and your chosen email provider credentials.
3. Run locally with Netlify CLI or the local test server:
   ```bash
   npx netlify dev
   # or for offline unit/E2E testing:
   node tests/local-server.mjs
   ```

## Updating Questions
Edit `QUESTIONS_WITH_KEY` in `netlify/functions/_lib/questions.mjs`. Do **not** place answer keys in `public/`. Redeploy after editing.
