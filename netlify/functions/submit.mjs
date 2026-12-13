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
import {
  acquireTeamSubmissionLock,
  markTeamSubmitted,
  releaseTeamSubmissionLock,
  verifyTeamAccessCode,
} from "./_lib/team-storage.mjs";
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
  const rate = await checkRateLimit("submit", ipHash, 120, 60_000);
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
  const registrationId = sanitizeText(rawBody.registrationId, 40).toUpperCase();
  const accessCode = sanitizeText(rawBody.accessCode, 40).toUpperCase();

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
  if (year && !ALLOWED_YEARS.has(year)) {
    return jsonResponse({ error: "Please select a valid Year of Study." }, 400);
  }
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(idempotencyKey)) {
    return jsonResponse({ error: "Missing or invalid submission idempotency key." }, 400);
  }
  if (!/^OB-TEAM-[A-F0-9]{8}$/.test(registrationId)) {
    return jsonResponse(
      { error: "Valid team registration is required before submitting this assessment." },
      403
    );
  }

  // Validate 15 MCQ selections (integers 0..3 or null when unanswered)
  const rawAnswers = rawBody.answers;
  if (!Array.isArray(rawAnswers) || rawAnswers.length !== TOTAL_QUESTIONS) {
    return jsonResponse(
      { error: `Exactly ${TOTAL_QUESTIONS} answers must be provided.` },
      400
    );
  }
  const answers = [];
  for (let i = 0; i < TOTAL_QUESTIONS; i += 1) {
    const val = rawAnswers[i];
    if (val === null || val === undefined || val === -1 || val === "") {
      answers.push(null);
      continue;
    }
    if (!Number.isInteger(val) || val < 0 || val > 3) {
      return jsonResponse(
        { error: `Invalid answer selection for Question ${i + 1}.` },
        400
      );
    }
    answers.push(val);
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

  // Enforce one assessment submission per registered team & member roll set
  const subLock = await acquireTeamSubmissionLock({
    registrationId,
    referenceId,
    submittedAt,
  });
  if (!subLock.ok) {
    if (subLock.code === "ALREADY_SUBMITTED") {
      const retryExisting = await getByIdempotencyKey(idempotencyKey);
      if (retryExisting) {
        return jsonResponse({
          ok: true,
          duplicate: true,
          referenceId: retryExisting.referenceId,
          submittedAt: retryExisting.submittedAt,
        });
      }
    }
    return jsonResponse(
      { ok: false, code: subLock.code, error: subLock.error },
      subLock.status
    );
  }

  if (subLock.team.accessCodeHash && !verifyTeamAccessCode(subLock.team, accessCode)) {
    await releaseTeamSubmissionLock({
      registrationId,
      acquiredRollSubKeys: subLock.acquiredRollSubKeys,
    });
    return jsonResponse(
      { error: "Invalid Team Access Code for this registration." },
      401
    );
  }

  const record = {
    referenceId,
    registrationId,
    teamName: subLock.team.teamName,
    teamMembers: subLock.team.members,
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
  let savedRecord;
  try {
    savedRecord = await saveSubmission(record, idempotencyKey, normalizedRoll);
    await markTeamSubmitted(registrationId, referenceId, submittedAt);
  } catch (err) {
    await releaseTeamSubmissionLock({
      registrationId,
      acquiredRollSubKeys: subLock.acquiredRollSubKeys,
    });
    throw err;
  }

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
