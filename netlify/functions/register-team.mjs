import {
  getClientIp,
  hashIp,
  jsonResponse,
  normalizeRollNumber,
  sanitizeText,
} from "./_lib/security.mjs";
import { checkRateLimit } from "./_lib/storage.mjs";
import {
  getTeamByIdempotencyKey,
  registerTeamAtomic,
} from "./_lib/team-storage.mjs";

const ALLOWED_YEARS = new Set([
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "Other",
]);

const INCOMPLETE_MSG = "Please provide the details of all three team members.";

export default async function handler(request) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }

  const ipHash = hashIp(getClientIp(request));
  const rate = await checkRateLimit("register-team", ipHash, 120, 60_000);
  if (!rate.allowed) {
    return jsonResponse(
      {
        error: "Too many registration attempts. Please wait a moment and try again.",
        retryAfterSec: rate.retryAfterSec,
      },
      429,
      { "Retry-After": String(rate.retryAfterSec || 60) }
    );
  }

  let body;
  try {
    const text = await request.text();
    if (text.length > 32_768) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }
    body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Malformed JSON request body" }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Invalid request payload" }, 400);
  }

  const teamName = sanitizeText(body.teamName, 80);
  if (teamName.length < 2 || !/^[a-zA-Z0-9 .,'_&-]{2,80}$/.test(teamName)) {
    return jsonResponse(
      { error: "Please enter a valid unique Team Name (2-80 characters)." },
      400
    );
  }

  const rawMembers = body.members;
  if (!Array.isArray(rawMembers)) {
    return jsonResponse({ error: INCOMPLETE_MSG }, 400);
  }
  if (rawMembers.length < 3) {
    return jsonResponse({ error: INCOMPLETE_MSG }, 400);
  }
  if (rawMembers.length > 3) {
    return jsonResponse(
      { error: "Each team must consist of exactly three members." },
      400
    );
  }

  const members = [];
  const seenRolls = new Set();

  for (let i = 0; i < 3; i += 1) {
    const m = rawMembers[i];
    if (!m || typeof m !== "object") {
      return jsonResponse({ error: INCOMPLETE_MSG }, 400);
    }
    const fullName = sanitizeText(m.fullName, 100);
    const rollNumber = sanitizeText(m.rollNumber, 40);
    const branch = sanitizeText(m.branch, 60);
    const year = sanitizeText(m.year, 24);

    if (i === 0 && fullName.length < 2) {
      return jsonResponse(
        { error: "Please provide the Team Leader's full name (at least 2 characters)." },
        400
      );
    }
    if (rollNumber.length < 2) {
      return jsonResponse(
        { error: "Please provide the roll numbers of all three team members." },
        400
      );
    }
    if (fullName && !/^[a-zA-Z0-9 .,'-]{2,100}$/.test(fullName)) {
      return jsonResponse(
        { error: `Member ${i + 1} Full Name contains unsupported characters.` },
        400
      );
    }
    if (!/^[a-zA-Z0-9/_-]{2,40}$/.test(rollNumber)) {
      return jsonResponse(
        {
          error: `Member ${i + 1} Roll Number must be 2-40 alphanumeric characters (hyphens/slashes allowed).`,
        },
        400
      );
    }
    if (year && !ALLOWED_YEARS.has(year)) {
      return jsonResponse(
        { error: `Please select a valid Year of Study for Member ${i + 1}.` },
        400
      );
    }

    const normRoll = normalizeRollNumber(rollNumber);
    if (seenRolls.has(normRoll)) {
      return jsonResponse(
        {
          error:
            "Duplicate participant within the same team. All three members must be distinct.",
        },
        400
      );
    }
    seenRolls.add(normRoll);
    members.push({ fullName, rollNumber, branch, year });
  }

  const idempotencyKey = sanitizeText(body.idempotencyKey, 80);
  if (idempotencyKey) {
    const existing = await getTeamByIdempotencyKey(idempotencyKey);
    if (existing) {
      return jsonResponse({
        ok: true,
        duplicate: true,
        registrationId: existing.registrationId,
        teamName: existing.teamName,
        registeredAt: existing.registeredAt,
        message:
          "Your team has been successfully registered! Your registration is complete, and no further submissions are required.",
      });
    }
  }

  const result = await registerTeamAtomic({
    teamName,
    members,
    idempotencyKey,
  });

  if (!result.ok) {
    return jsonResponse(
      { ok: false, code: result.code, error: result.error },
      result.status
    );
  }

  return jsonResponse(
    {
      ok: true,
      duplicate: false,
      registrationId: result.record.registrationId,
      accessCode: result.accessCode,
      teamName: result.record.teamName,
      registeredAt: result.record.registeredAt,
      status: result.record.status,
      message:
        "Your team has been successfully registered! Your registration is complete, and no further submissions are required.",
    },
    201
  );
}
