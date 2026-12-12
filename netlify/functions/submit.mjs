import { TOTAL_QUESTIONS, evaluateAnswers } from "./_lib/questions.mjs";
import {
  generateReferenceId,
  getClientIp,
  hashIp,
  jsonResponse,
  normalizeRollNumber,
  sanitizeText,
} from "./_lib/security.mjs";
import {
  checkRateLimit,
  getByIdempotencyKey,
  saveSubmission,
  updateSubmission,
} from "./_lib/storage.mjs";
import { sendSubmissionEmail } from "./_lib/email.mjs";

const ALLOWED_YEARS = new Set([
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "Other",
]);

export default async function handler(request) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }

  const ipHash = hashIp(getClientIp(request));
  const rate = await checkRateLimit("submit", ipHash, 20, 60_000);
  if (!rate.allowed) {
    return jsonResponse(
      {
        error: "Too many submission attempts. Please wait a moment and try again.",
        retryAfterSec: rate.retryAfterSec,
      },
      429,
      { "Retry-After": String(rate.retryAfterSec || 60) }
    );
  }

  let rawBody;
  try {
    const text = await request.text();
    if (text.length > 32_768) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }
    rawBody = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Malformed JSON request body" }, 400);
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return jsonResponse({ error: "Invalid request payload" }, 400);
  }

  // Validate participant fields
  const fullName = sanitizeText(rawBody.fullName, 100);
  const rollNumber = sanitizeText(rawBody.rollNumber, 40);
  const branch = sanitizeText(rawBody.branch, 60);
  const year = sanitizeText(rawBody.year, 24);
  const idempotencyKey = sanitizeText(rawBody.idempotencyKey, 80);

  if (fullName.length < 2) {
    return jsonResponse({ error: "Full Name must be at least 2 characters." }, 400);
  }
  if (!/^[a-zA-Z0-9 .,'-]{2,100}$/.test(fullName)) {
    return jsonResponse({ error: "Full Name contains unsupported characters." }, 400);
  }
  if (rollNumber.length < 2 || !/^[a-zA-Z0-9/_-]{2,40}$/.test(rollNumber)) {
    return jsonResponse(
      { error: "Roll Number must be 2-40 alphanumeric characters (hyphens/slashes allowed)." },
      400
    );
  }
  if (branch.length < 2) {
    return jsonResponse({ error: "Branch is required." }, 400);
  }
  if (!ALLOWED_YEARS.has(year)) {
    return jsonResponse({ error: "Please select a valid Year of Study." }, 400);
  }
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(idempotencyKey)) {
    return jsonResponse({ error: "Missing or invalid submission idempotency key." }, 400);
  }

  // Validate exactly 15 legitimate answers (integers 0..3)
  const answers = rawBody.answers;
  if (!Array.isArray(answers) || answers.length !== TOTAL_QUESTIONS) {
    return jsonResponse(
      { error: `Exactly ${TOTAL_QUESTIONS} answers must be provided.` },
      400
    );
  }
  for (let i = 0; i < TOTAL_QUESTIONS; i += 1) {
    const val = answers[i];
    if (!Number.isInteger(val) || val < 0 || val > 3) {
      return jsonResponse(
        { error: `Invalid answer selection for Question ${i + 1}.` },
        400
      );
    }
  }

  // Check idempotency key before creating a new record
  const existing = await getByIdempotencyKey(idempotencyKey);
  if (existing) {
    return jsonResponse({
      ok: true,
      duplicate: true,
      referenceId: existing.referenceId,
      submittedAt: existing.submittedAt,
    });
  }

  // Compute score strictly server-side (ignore any client-supplied score/percentage)
  const evaluation = evaluateAnswers(answers);
  const referenceId = generateReferenceId();
  const submittedAt = new Date().toISOString();
  const normalizedRoll = normalizeRollNumber(rollNumber);

  const record = {
    referenceId,
    submittedAt,
    fullName,
    rollNumber,
    normalizedRoll,
    branch,
    year,
    idempotencyKey,
    answers,
    ...evaluation,
    emailStatus: "queued",
    emailProvider: null,
    emailMessageId: null,
    emailError: null,
    emailAttempts: 1,
    lastEmailAttemptAt: null,
  };

  // Persist submission BEFORE attempting email delivery so provider downtime never loses data
  const savedRecord = await saveSubmission(record, idempotencyKey, normalizedRoll);

  // Dispatch automated email notification to operationblackoutfarheen@gmail.com
  const emailResult = await sendSubmissionEmail(savedRecord);
  if (emailResult.emailStatus !== "accepted") {
    console.warn("[OPERATION BLACKOUT EMAIL NOT SENT]", {
      referenceId,
      emailStatus: emailResult.emailStatus,
      emailProvider: emailResult.emailProvider,
      emailError: emailResult.emailError,
    });
  }
  await updateSubmission(referenceId, {
    ...emailResult,
    lastEmailAttemptAt: new Date().toISOString(),
  });

  // Never expose score, percentage, or correct answers to the participant
  return jsonResponse(
    {
      ok: true,
      duplicate: false,
      referenceId,
      submittedAt,
      emailStatus: emailResult.emailStatus,
    },
    201
  );
}
