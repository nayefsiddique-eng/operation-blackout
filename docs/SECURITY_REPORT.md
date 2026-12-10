# Security Report — Operation Blackout

## Implemented Controls
1. **Answer Key Isolation:** All 15 correct answers reside exclusively in `netlify/functions/_lib/questions.mjs`. Neither `public/` assets nor `/api/questions` expose `correctIndex`.
2. **Server-Side Scoring:** `/api/submit` validates all 15 answers (`0..3` integers) and computes scores server-side. Client-supplied `score` or `percentage` fields are ignored.
3. **Input Validation & XSS Protection:** All participant fields are length-bounded, regex-validated, and stripped of control characters and `<` `>` via `sanitizeText()`. DOM rendering uses `textContent` rather than `innerHTML` for user data.
4. **Idempotency & Rate Limiting:** `/api/submit` enforces client idempotency keys (`idem:<key>`) and IP-hashed rate limiting (20 req/min). `/api/admin/auth` enforces 10 login attempts/min per IP.
5. **Organiser Authentication:** `/api/admin/auth` uses SHA-256 timing-safe comparison (`crypto.timingSafeEqual`) and issues HMAC-SHA256 signed `HttpOnly; Secure; SameSite=Strict` cookies.
6. **CSV Formula Injection Protection:** `csvEscape()` prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`.
7. **HTTP Security Headers (`netlify.toml`):** Enforces strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security`.

## Residual Risks & Operational Notes
- **Email Provider Configuration:** Automated email delivery requires setting `RESEND_API_KEY`, `BREVO_API_KEY`, or `SMTP_*` in Netlify Environment Variables.
- **Password Rotation:** Rotate `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` in Netlify after the event.
