import { jsonResponse, sanitizeText } from "./_lib/security.mjs";
import { checkTeamAvailability } from "./_lib/team-storage.mjs";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  "CDN-Cache-Control": "no-store",
};

export default async function handler(request) {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405, NO_CACHE_HEADERS);
  }

  const url = new URL(request.url);
  const rawName = sanitizeText(url.searchParams.get("teamName") || "", 80);
  const rawRolls = (url.searchParams.get("rollNumbers") || "")
    .split(",")
    .map((r) => sanitizeText(r, 40))
    .filter((r) => r.length >= 2)
    .slice(0, 3);

  if (rawName.length < 2 && rawRolls.length === 0) {
    return jsonResponse(
      {
        available: false,
        status: "INVALID",
        error: "Team name must be at least 2 characters.",
      },
      400,
      NO_CACHE_HEADERS
    );
  }

  const result = await checkTeamAvailability({
    teamName: rawName,
    rollNumbers: rawRolls,
  });

  return jsonResponse(
    {
      available: result.available,
      status: result.status,
      normalizedTeamName: result.normalizedTeamName,
      message: result.message,
    },
    200,
    NO_CACHE_HEADERS
  );
}
