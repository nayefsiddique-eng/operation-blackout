import { jsonResponse, sanitizeText } from "./_lib/security.mjs";
import { isTeamNameAvailable } from "./_lib/team-storage.mjs";

export default async function handler(request) {
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const url = new URL(request.url);
  const rawName = sanitizeText(url.searchParams.get("teamName") || "", 80);
  if (rawName.length < 2) {
    return jsonResponse(
      { available: false, error: "Team name must be at least 2 characters." },
      400
    );
  }

  const result = await isTeamNameAvailable(rawName);
  return jsonResponse({
    available: result.available,
    normalizedTeamName: result.normalized,
    message: result.available
      ? "Team name is available."
      : "This team name has already been registered. Duplicate team names are not permitted.",
  });
}
