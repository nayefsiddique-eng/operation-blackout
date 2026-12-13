import {
  getClientIp,
  hashIp,
  jsonResponse,
  sanitizeText,
} from "./_lib/security.mjs";
import { checkRateLimit } from "./_lib/storage.mjs";
import {
  getTeamByRegistrationId,
  verifyTeamAccessCode,
} from "./_lib/team-storage.mjs";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
};

export default async function handler(request) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, NO_CACHE_HEADERS);
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return jsonResponse(
      { error: "Content-Type must be application/json" },
      415,
      NO_CACHE_HEADERS
    );
  }

  const ipHash = hashIp(getClientIp(request));
  const rate = await checkRateLimit("team-resume", ipHash, 20, 60_000);
  if (!rate.allowed) {
    return jsonResponse(
      { error: "Too many recovery attempts. Please wait a moment and try again." },
      429,
      { ...NO_CACHE_HEADERS, "Retry-After": String(rate.retryAfterSec || 60) }
    );
  }

  let body;
  try {
    const text = await request.text();
    if (text.length > 4096) {
      return jsonResponse({ error: "Payload too large" }, 413, NO_CACHE_HEADERS);
    }
    body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Malformed JSON request body" }, 400, NO_CACHE_HEADERS);
  }

  const registrationId = sanitizeText(body?.registrationId, 40).toUpperCase();
  const accessCode = sanitizeText(body?.accessCode, 40).toUpperCase();

  if (!/^OB-TEAM-[A-F0-9]{8}$/.test(registrationId) || accessCode.length < 6) {
    return jsonResponse(
      { error: "Invalid Registration ID or Team Access Code." },
      401,
      NO_CACHE_HEADERS
    );
  }

  const team = await getTeamByRegistrationId(registrationId);
  if (!team || !verifyTeamAccessCode(team, accessCode)) {
    return jsonResponse(
      { error: "Invalid Registration ID or Team Access Code." },
      401,
      NO_CACHE_HEADERS
    );
  }

  if (team.status === "SUBMITTED") {
    return jsonResponse(
      {
        ok: false,
        code: "ALREADY_SUBMITTED",
        error:
          "This team has already completed today's assessment. Multiple attempts are not permitted.",
      },
      409,
      NO_CACHE_HEADERS
    );
  }

  return jsonResponse(
    {
      ok: true,
      team: {
        registrationId: team.registrationId,
        teamName: team.teamName,
        registeredAt: team.registeredAt,
        status: team.status || "REGISTERED",
        members: (team.members || []).map((m) => ({
          fullName: m.fullName,
          rollNumber: m.rollNumber,
          branch: m.branch,
          year: m.year,
        })),
      },
    },
    200,
    NO_CACHE_HEADERS
  );
}
