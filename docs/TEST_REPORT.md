# Test Report — Operation Blackout

## 1. Unit & Security Tests (`tests/unit-security.mjs`)
- **Status:** PASSED (`ALL UNIT & SECURITY TESTS PASSED`)
- **Verified Cases:**
  - All 15 questions preserved; `correctIndex` and `ANSWER_KEY` absent from `public/` and `/api/questions`.
  - Server-side scoring accuracy: `15/15` (100%), `0/15` (0%), and mixed `9/15` (60%).
  - Client-supplied tampered score (`score: 15` on all-wrong answers) ignored; server recorded `0/15`.
  - Idempotency key prevents duplicate records on retry.
  - Unauthenticated `/api/admin/submissions` returns `401`.
  - XSS (`<script>`) stripping and CSV formula injection (`=CMD(...)`) neutralization verified.
  - Email subject and 15-question detailed report format verified.

## 2. End-to-End & Visual Browser Tests (`tests/e2e.spec.mjs`)
- **Target:** Live Production (`https://operation-blackout-176.netlify.app`)
- **Status:** PASSED (`1 passed (27.3s)`)
- **Verified Flows:**
  - Desktop (`1440x900`) and Mobile (`375x812`) landing page render with zero horizontal overflow.
  - Registration form validation rejects empty required fields and accepts valid input.
  - All 15 questions render, answer selection updates progress (`EVIDENCE RECORDED`), and `localStorage` refresh recovery restores progress after reload.
  - Review screen blocks incomplete submissions, requires confirmation checkbox, and submits to `/api/submit`.
  - Confirmation screen displays `REFERENCE ID: OB-XXXXXXXX`.
  - Organiser portal (`/admin`) rejects invalid password, accepts valid password, displays `15/15 (100%)` submission, and deletes QA record.
- **Screenshots Captured:** `deliverables/screenshots/01-desktop-landing.png` through `08-admin-dashboard.png`.

## 3. Production Email Verification
- **Status:** `IMPLEMENTED BUT UNVERIFIED` (External Credential Required)
- **Observation:** `/api/health` returned `emailConfigured: false` because no `RESEND_API_KEY`, `BREVO_API_KEY`, or `SMTP_*` environment variables are configured in Netlify yet. Submissions are safely persisted in Netlify Blobs with `emailStatus: "unconfigured"` and can be dispatched via **Retry Email** in `/admin` once credentials are added.

## 4. Lighthouse Audit (`deliverables/lighthouse-report.json`)
- **Target:** `https://operation-blackout-176.netlify.app`
- **Measured Scores:**
  - **Performance:** 79
  - **Accessibility:** 100
  - **Best Practices:** 92
  - **SEO:** 100
  - **Agentic Browsing:** 100

## 5. QR Code Verification
- **Original Poster QR:** Decoded to `https://q.me-qr.com/yjmgrb0i` (outdated third-party link).
- **Production QR (`deliverables/qr/operation-blackout-qr.png` & `.svg`):** Decoded via `jsQR` to `https://operation-blackout-176.netlify.app`.
- **Revised Poster (`deliverables/poster-revised.png`):** Decoded via `jsQR` to `https://operation-blackout-176.netlify.app`.
