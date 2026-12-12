import {
  csvEscape,
  getAdminSession,
  jsonResponse,
  sanitizeText,
} from "./_lib/security.mjs";
import {
  deleteSubmission,
  getSubmission,
  isSessionJtiRevoked,
  listSubmissions,
  updateSubmission,
} from "./_lib/storage.mjs";
import { sendSubmissionEmail } from "./_lib/email.mjs";

export default async function handler(request) {
  const session = getAdminSession(request);
  if (!session || (await isSessionJtiRevoked(session.jti))) {
    return jsonResponse({ error: "Unauthorized. Organiser login required." }, 401);
  }

  if (request.method === "GET") {
    const url = new URL(request.url);
    const format = url.searchParams.get("format");
    const submissions = await listSubmissions();

    if (format === "csv") {
      const headers = [
        "Reference ID",
        "Submitted At",
        "Full Name",
        "Roll Number",
        "Branch",
        "Year",
        "Score",
        "Total Questions",
        "Percentage",
        "Duplicate Roll",
        "Email Status",
        "Email Provider",
      ];
      const rows = submissions.map((s) =>
        [
          s.referenceId,
          s.submittedAt,
          s.fullName,
          s.rollNumber,
          s.branch,
          s.year,
          s.score,
          s.totalQuestions,
          `${s.percentage}%`,
          s.isDuplicateRoll ? "YES" : "NO",
          s.emailStatus,
          s.emailProvider || "",
        ]
          .map(csvEscape)
          .join(",")
      );

      const csv = [headers.map(csvEscape).join(","), ...rows].join("\r\n");
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="operation-blackout-submissions.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const stats = {
      total: submissions.length,
      duplicateCount: submissions.filter((s) => s.isDuplicateRoll).length,
      emailAccepted: submissions.filter((s) => s.emailStatus === "accepted").length,
      emailFailed: submissions.filter((s) => s.emailStatus === "failed").length,
      emailUnconfigured: submissions.filter(
        (s) => s.emailStatus === "unconfigured"
      ).length,
      averageScore:
        submissions.length > 0
          ? Number(
              (
                submissions.reduce((acc, s) => acc + (s.score || 0), 0) /
                submissions.length
              ).toFixed(2)
            )
          : 0,
    };

    return jsonResponse({ stats, submissions });
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const action = sanitizeText(body?.action, 32);

    if (action === "recover-pending") {
      const submissions = await listSubmissions();
      const pending = submissions.filter((s) => s.emailStatus !== "accepted");
      let recovered = 0;
      let failed = 0;
      const results = [];

      for (const record of pending) {
        const emailResult = await sendSubmissionEmail(record);
        await updateSubmission(record.referenceId, {
          ...emailResult,
          emailAttempts: (record.emailAttempts || 0) + 1,
          lastEmailAttemptAt: new Date().toISOString(),
        });
        if (emailResult.emailStatus === "accepted") recovered += 1;
        else failed += 1;
        results.push({
          referenceId: record.referenceId,
          emailStatus: emailResult.emailStatus,
          emailError: emailResult.emailError,
        });
      }

      return jsonResponse({
        ok: failed === 0,
        totalPending: pending.length,
        recovered,
        failed,
        results,
      });
    }

    const referenceId = sanitizeText(body?.referenceId, 32);
    if (!referenceId) {
      return jsonResponse({ error: "referenceId is required" }, 400);
    }

    if (action === "retry-email") {
      const record = await getSubmission(referenceId);
      if (!record) {
        return jsonResponse({ error: "Submission not found" }, 404);
      }
      if (record.emailStatus === "accepted") {
        return jsonResponse({
          ok: true,
          alreadyAccepted: true,
          submission: record,
        });
      }
      const emailResult = await sendSubmissionEmail(record);
      const updated = await updateSubmission(referenceId, {
        ...emailResult,
        emailAttempts: (record.emailAttempts || 0) + 1,
        lastEmailAttemptAt: new Date().toISOString(),
      });
      return jsonResponse({ ok: true, submission: updated });
    }

    if (action === "delete") {
      const deleted = await deleteSubmission(referenceId);
      if (!deleted) {
        return jsonResponse({ error: "Submission not found" }, 404);
      }
      return jsonResponse({ ok: true, deleted: referenceId });
    }

    return jsonResponse({ error: "Unsupported action" }, 400);
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
}
