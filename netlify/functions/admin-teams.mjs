import {
  csvEscape,
  getAdminSession,
  jsonResponse,
  sanitizeText,
} from "./_lib/security.mjs";
import { deleteTeamForTest, listTeams } from "./_lib/team-storage.mjs";
import { isSessionJtiRevoked } from "./_lib/storage.mjs";

export default async function handler(request) {
  const session = getAdminSession(request);
  if (!session || (await isSessionJtiRevoked(session.jti))) {
    return jsonResponse({ error: "Unauthorized. Organiser login required." }, 401);
  }

  if (request.method === "GET") {
    const url = new URL(request.url);
    const format = url.searchParams.get("format");
    const teams = await listTeams();

    if (format === "csv") {
      const headers = [
        "Registration ID",
        "Team Name",
        "Status",
        "Registered At",
        "Member 1 Name",
        "Member 1 Roll",
        "Member 1 Branch",
        "Member 1 Year",
        "Member 2 Name",
        "Member 2 Roll",
        "Member 2 Branch",
        "Member 2 Year",
        "Member 3 Name",
        "Member 3 Roll",
        "Member 3 Branch",
        "Member 3 Year",
      ];
      const rows = teams.map((t) => {
        const [m1 = {}, m2 = {}, m3 = {}] = t.members || [];
        return [
          t.registrationId,
          t.teamName,
          t.status || "REGISTERED",
          t.registeredAt,
          m1.fullName || "",
          m1.rollNumber || "",
          m1.branch || "",
          m1.year || "",
          m2.fullName || "",
          m2.rollNumber || "",
          m2.branch || "",
          m2.year || "",
          m3.fullName || "",
          m3.rollNumber || "",
          m3.branch || "",
          m3.year || "",
        ]
          .map(csvEscape)
          .join(",");
      });

      const csv = [headers.map(csvEscape).join(","), ...rows].join("\r\n");
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="operation-blackout-teams.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const totalTeams = teams.length;
    const totalParticipants = teams.reduce(
      (sum, t) => sum + (Array.isArray(t.members) ? t.members.length : 0),
      0
    );

    return jsonResponse({
      stats: {
        totalTeams,
        totalParticipants,
      },
      teams: teams.map(({ accessCodeHash, ...safeTeam }) => safeTeam),
    });
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const action = sanitizeText(body?.action, 32);
    const registrationId = sanitizeText(body?.registrationId, 40);
    if (action === "delete" && registrationId) {
      const deleted = await deleteTeamForTest(registrationId);
      if (!deleted) {
        return jsonResponse({ error: "Team registration not found" }, 404);
      }
      return jsonResponse({ ok: true, deleted: registrationId });
    }
    return jsonResponse({ error: "Unsupported action" }, 400);
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
}
