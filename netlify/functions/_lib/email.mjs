import nodemailer from "nodemailer";

const DEFAULT_RECIPIENT = "operationblackoutfarheen@gmail.com";

export function detectEmailProvider() {
  if (process.env.RESEND_API_KEY) return "resend";
  if (process.env.BREVO_API_KEY) return "brevo";
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return "smtp";
  }
  return null;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Formats the exact required plain-text and HTML email report.
 */
export function buildSubmissionEmail(record) {
  const subject = `[OPERATION BLACKOUT] Assessment Submission | ${record.fullName} | ${record.rollNumber}`;
  const attemptedCount = (record.breakdown || []).filter(
    (b) => b.selectedIndex !== null && b.selectedIndex !== undefined
  ).length;
  const unansweredCount = (record.totalQuestions || 0) - attemptedCount;

  const textLines = [
    "OPERATION BLACKOUT",
    "University Breach Investigation",
    "",
    "PARTICIPANT INFORMATION",
    `Full Name: ${record.fullName}`,
    `Roll Number: ${record.rollNumber}`,
    `Branch: ${record.branch || "—"}`,
    `Year: ${record.year || "—"}`,
    `Submission Reference: ${record.referenceId}`,
    `Submission Date and Time: ${record.submittedAt}`,
    ...(record.isDuplicateRoll
      ? [`Duplicate Roll Notice: Roll number has ${record.previousSubmissionsForRoll.length} prior submission(s)`]
      : []),
    "",
    "ASSESSMENT RESULTS",
    `Total Questions: ${record.totalQuestions}`,
    `Attempted Questions: ${attemptedCount}`,
    `Unanswered Questions: ${unansweredCount}`,
    `Correct Answers: ${record.correctCount}`,
    `Incorrect Answers: ${record.incorrectCount}`,
    `Final Score: ${record.score} / ${record.totalQuestions}`,
    `Percentage: ${record.percentage}%`,
    "",
    "DETAILED RESPONSE REPORT",
    ...record.breakdown.flatMap((item) => [
      `Q${String(item.questionNumber).padStart(2, "0")}. ${item.questionText}`,
      `   Selected Answer: ${item.selectedAnswer || "(UNANSWERED)"}`,
      `   Correct Answer:  ${item.correctAnswer}`,
      `   Status:          ${item.status.toUpperCase()}`,
      "",
    ]),
  ];

  const rowsHtml = record.breakdown
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #2a2a2a;color:#a5a5a5;font-family:monospace;">${String(item.questionNumber).padStart(2, "0")}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #2a2a2a;color:#f0e7d5;">${escapeHtml(item.questionText)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #2a2a2a;color:#f0e7d5;">${escapeHtml(item.selectedAnswer)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #2a2a2a;color:#d4af37;">${escapeHtml(item.correctAnswer)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #2a2a2a;font-weight:700;color:${item.isCorrect ? "#4ade80" : "#f87171"};">${item.status.toUpperCase()}</td>
      </tr>`
    )
    .join("");

  const html = `
  <div style="background:#080808;color:#f0e7d5;font-family:Inter,Segoe UI,Arial,sans-serif;padding:24px;max-width:780px;margin:0 auto;border:1px solid #750d16;">
    <div style="border-bottom:2px solid #b91c2c;padding-bottom:16px;margin-bottom:20px;">
      <p style="margin:0;color:#d4af37;font-size:12px;letter-spacing:2px;text-transform:uppercase;">University Breach Investigation // NSAKCET</p>
      <h1 style="margin:6px 0 4px;font-size:26px;letter-spacing:1.5px;color:#f0e7d5;">OPERATION BLACKOUT</h1>
      <p style="margin:0;color:#a5a5a5;font-size:14px;">University Breach Investigation &mdash; Official Submission Report</p>
    </div>

    <h2 style="font-size:14px;letter-spacing:1.5px;color:#d4af37;text-transform:uppercase;margin:0 0 10px;">Participant Information</h2>
    <table style="width:100%;border-collapse:collapse;background:#171717;margin-bottom:20px;font-size:14px;">
      <tr><td style="padding:8px 12px;color:#a5a5a5;width:210px;">Full Name</td><td style="padding:8px 12px;color:#f0e7d5;font-weight:600;">${escapeHtml(record.fullName)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Roll Number</td><td style="padding:8px 12px;color:#f0e7d5;font-family:monospace;">${escapeHtml(record.rollNumber)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Branch</td><td style="padding:8px 12px;color:#f0e7d5;">${escapeHtml(record.branch)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Year</td><td style="padding:8px 12px;color:#f0e7d5;">${escapeHtml(record.year)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Submission Reference</td><td style="padding:8px 12px;color:#d4af37;font-family:monospace;font-weight:700;">${escapeHtml(record.referenceId)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Submission Date &amp; Time</td><td style="padding:8px 12px;color:#f0e7d5;font-family:monospace;">${escapeHtml(record.submittedAt)}</td></tr>
    </table>

    <h2 style="font-size:14px;letter-spacing:1.5px;color:#d4af37;text-transform:uppercase;margin:0 0 10px;">Assessment Results</h2>
    <table style="width:100%;border-collapse:collapse;background:#171717;margin-bottom:24px;font-size:14px;">
      <tr><td style="padding:8px 12px;color:#a5a5a5;width:210px;">Total Questions</td><td style="padding:8px 12px;color:#f0e7d5;">${record.totalQuestions}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Correct Answers</td><td style="padding:8px 12px;color:#4ade80;font-weight:700;">${record.correctCount}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Incorrect Answers</td><td style="padding:8px 12px;color:#f87171;font-weight:700;">${record.incorrectCount}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Final Score</td><td style="padding:8px 12px;color:#f0e7d5;font-weight:700;">${record.score} / ${record.totalQuestions}</td></tr>
      <tr><td style="padding:8px 12px;color:#a5a5a5;">Percentage</td><td style="padding:8px 12px;color:#d4af37;font-weight:700;">${record.percentage}%</td></tr>
    </table>

    <h2 style="font-size:14px;letter-spacing:1.5px;color:#d4af37;text-transform:uppercase;margin:0 0 10px;">Detailed Response Report</h2>
    <table style="width:100%;border-collapse:collapse;background:#171717;font-size:13px;">
      <thead>
        <tr style="background:#750d16;color:#f0e7d5;text-align:left;">
          <th style="padding:10px 12px;">#</th>
          <th style="padding:10px 12px;">Question</th>
          <th style="padding:10px 12px;">Selected Answer</th>
          <th style="padding:10px 12px;">Correct Answer</th>
          <th style="padding:10px 12px;">Status</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;

  return { subject, text: textLines.join("\n"), html };
}

async function sendViaResend({ to, from, subject, text, html }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Resend HTTP ${res.status}`);
  }
  return { messageId: data.id || null, status: "accepted" };
}

async function sendViaBrevo({ to, from, subject, text, html }) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: { email: from, name: "Operation Blackout" },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Brevo HTTP ${res.status}`);
  }
  return { messageId: data.messageId || null, status: "accepted" };
}

async function sendViaSmtp({ to, from, subject, text, html }) {
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  const info = await transporter.sendMail({
    from,
    to,
    subject,
    text,
    html,
  });
  return { messageId: info.messageId || null, status: "accepted" };
}

/**
 * Dispatches submission email with retry backoff.
 * Distinguishes accurately between unconfigured, accepted, and failed states.
 */
export async function sendSubmissionEmail(record) {
  const provider = detectEmailProvider();
  if (!provider) {
    return {
      emailStatus: "unconfigured",
      emailProvider: null,
      emailMessageId: null,
      emailError:
        "No email provider configured (set RESEND_API_KEY, BREVO_API_KEY, or SMTP_* env vars).",
    };
  }

  const to = process.env.ORGANISER_EMAIL || DEFAULT_RECIPIENT;
  const from =
    process.env.EMAIL_FROM ||
    (provider === "resend"
      ? "Operation Blackout <onboarding@resend.dev>"
      : process.env.SMTP_USER || DEFAULT_RECIPIENT);

  const { subject, text, html } = buildSubmissionEmail(record);
  const sender =
    provider === "resend"
      ? sendViaResend
      : provider === "brevo"
      ? sendViaBrevo
      : sendViaSmtp;

  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = await sender({ to, from, subject, text, html });
      return {
        emailStatus: result.status, // "accepted" by provider API/SMTP
        emailProvider: provider,
        emailMessageId: result.messageId,
        emailError: null,
      };
    } catch (err) {
      lastError = err?.message || "Unknown email transport error";
      console.error("[OPERATION BLACKOUT EMAIL ERROR]", {
        provider,
        attempt,
        referenceId: record.referenceId,
        error: lastError,
      });
      const isAuthFailure =
        err?.code === "EAUTH" ||
        /535[- ]5\.7\.8|Username and Password not accepted|Invalid login|Authentication failed/i.test(
          lastError
        );
      if (isAuthFailure) {
        break;
      }
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 250 * attempt));
      }
    }
  }

  return {
    emailStatus: "failed",
    emailProvider: provider,
    emailMessageId: null,
    emailError: lastError,
  };
}
