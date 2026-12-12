# Operation Blackout — Technical & Security Audit Report

**Project:** Operation Blackout (`operation-blackout-176`)  
**Production URL:** https://operation-blackout-176.netlify.app  
**Netlify Project ID:** `d4a5e0c4-618e-4be9-9805-1c08a6c23beb`  
**Local & Remote Commit:** `563a931` (`origin/main` synchronized)  
**Audit Date:** 2026-12-12  

---

## 1. Architecture Overview
```
Browser (HTML/CSS/JS, CSP-hardened)
   │
   ├── GET  /                     -> public/index.html (200)
   ├── GET  /admin                -> public/admin.html (200)
   ├── GET  /api/health           -> netlify/functions/health.mjs (200)
   ├── GET  /api/questions        -> netlify/functions/questions.mjs (200, no answers)
   ├── GET  /api/team-availability-> netlify/functions/team-availability.mjs (200/400)
   ├── POST /api/register-team    -> netlify/functions/register-team.mjs (201/400/409/429)
   ├── POST /api/submit           -> netlify/functions/submit.mjs (201/400/413/415/429)
   ├── *    /api/admin/auth       -> netlify/functions/admin-auth.mjs (200/401/429/503)
   ├── *    /api/admin/submissions-> netlify/functions/admin-submissions.mjs (200/401)
   └── *    /api/admin/teams      -> netlify/functions/admin-teams.mjs (200/401)
                                          │
                                          ├── Netlify Blobs (submissions, teams, ratelimit)
                                          └── SMTP (smtp.gmail.com:587)
```

## 2. Secret & Supply Chain Audit
- **Git History & Working Tree Secret Scan:** `0` secret hits across all commits and tracked/untracked source files. `.env` and `.env.*` (except `.env.example`) are excluded via `.gitignore`.
- **Dependency Audit (`npm audit` & `npm audit --omit=dev`):** `0` vulnerabilities found.

## 3. Security Findings & Remediation Status
| ID | Severity | Finding | Remediation (Commit `563a931`) | Status |
| :--- | :--- | :--- | :--- | :--- |
| SEC-01 | Medium | Static fallback session signing secret in `security.mjs` when `ADMIN_SESSION_SECRET` and `ADMIN_PASSWORD` are unset | Removed static fallback; `getSessionSecret()` returns `null` and `verifySessionToken()` fails closed | Fixed in `563a931` (pending prod deploy) |
| SEC-02 | Medium | Stateless logout (`DELETE /api/admin/auth`) cleared cookie without revoking `jti` server-side | Added `revokeSessionJti` / `isSessionJtiRevoked` in `storage.mjs` and enforced in all admin functions | Fixed in `563a931` (pending prod deploy) |
| SEC-03 | Medium | Potential orphaned `teamname:` / `teammembers:` locks if `team:` persistence failed in `team-storage.mjs` | Wrapped step 3 persistence in `try/catch` with `Promise.allSettled` lock rollback | Fixed in `563a931` (pending prod deploy) |
| SEC-04 | Low | Unbounded SMTP socket/connection timeouts and 3x retry on auth failure in `email.mjs` | Added 10s/10s/15s timeouts and immediate loop break on `EAUTH` / `535-5.7.8` | Fixed in `563a931` (pending prod deploy) |
| SEC-05 | Low | Missing `COOP`/`CORP` headers in `netlify.toml` and 16 KB body limit on `admin-auth.mjs` | Added `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, and 16 KB limit | Fixed in `563a931` (pending prod deploy) |

## 4. Functional, HTTP & Playwright QA Results
- **Unit & Security Suite (`tests/unit-security.mjs`):** Passed.
- **Team Registration & Concurrency Suite (`tests/team-registration.mjs`):** All `13` tests passed (including order-independent membership, case/whitespace normalization, atomic locking, and rollback).
- **Playwright E2E (`tests/e2e.spec.mjs`):** Passed (`1 passed`, 20.5s).
- **4-Viewport Visual QA (`1440x900`, `768x1024`, `390x844`, `375x812`):** `0` horizontal overflow, `0` broken images, `0` console errors, `0` failed requests.
- **Live Hosted Checks (`https://operation-blackout-176.netlify.app`):** `/` (`200`), `/admin` (`200`), `/api/health` (`200`, `emailConfigured: true`, `emailProvider: "smtp"`), `/api/questions` (`200`, `15` questions, no answer leakage), `/api/admin/submissions` unauth (`401`), `/api/admin/teams` unauth (`401`), unknown route (`404`), `POST /api/questions` (`405`), invalid `/api/team-availability` (`400`).

## 5. Known Limitations & Release Verdict
- **Deployment Access Limitation:** `git push origin main` succeeded (`563a931`), but `npx netlify deploy --prod` returned `JSONHTTPError: Forbidden` because the active CLI user (`cla123`) does not have deploy permission on `operation-blackout-176`.
- **Verdict:** **CONDITIONAL GO** — All code-level security fixes are committed and verified locally and in `origin/main`; production deployment of `563a931` by the authorised Netlify site owner is required to activate the `563a931` hardenings on `https://operation-blackout-176.netlify.app`.
