# Organiser Guide — Operation Blackout

## Accessing the Organiser Console
1. Navigate to `https://operation-blackout-176.netlify.app/admin`.
2. Enter the organiser password (`ADMIN_PASSWORD` configured in Netlify environment variables).
3. Sessions remain active for 8 hours via an `HttpOnly`, `SameSite=Strict`, `Secure` signed cookie.

## Dashboard Capabilities
- **Summary Metrics:** Total submissions, average score, duplicate roll flags, and email delivery counts.
- **Search & Sort:** Filter by participant name, roll number, branch, or reference ID (`OB-XXXXXXXX`); sort by newest, highest score, lowest score, or roll number.
- **Individual Inspection:** Click **Inspect** on any row to view all 15 questions, the participant's selected answer, the official correct answer, and Correct/Incorrect status.
- **Duplicate Roll Detection:** Submissions sharing a roll number with an earlier submission are flagged with a `DUP` badge.
- **CSV Export:** Click **Export CSV** to download `operation-blackout-submissions.csv` (formula-injection hardened).
- **Email Retry:** Click **Retry Email** on any submission whose email status is `UNCONFIGURED` or `FAILED`.

## Data Retention & Deletion
- Records are stored in Netlify Blobs (`operation-blackout-submissions`).
- Authorised organisers can delete individual test records via `POST /api/admin/submissions` with `{"action":"delete","referenceId":"OB-XXXXXXXX"}` while authenticated, or purge the blob store in the Netlify dashboard after the event concludes.
