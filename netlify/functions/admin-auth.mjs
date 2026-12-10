import {
  buildLogoutCookie,
  buildSessionCookie,
  getAdminSession,
  getClientIp,
  hashIp,
  jsonResponse,
  signSessionToken,
  timingSafeCompare,
} from "./_lib/security.mjs";
import { checkRateLimit } from "./_lib/storage.mjs";

export default async function handler(request) {
  if (request.method === "GET") {
    const session = getAdminSession(request);
    return jsonResponse({ authenticated: Boolean(session) });
  }

  if (request.method === "DELETE") {
    return jsonResponse(
      { ok: true, authenticated: false },
      200,
      { "Set-Cookie": buildLogoutCookie(request) }
    );
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const configuredPassword = process.env.ADMIN_PASSWORD;
  if (!configuredPassword) {
    return jsonResponse(
      {
        error:
          "Organiser dashboard authentication is not configured. Set ADMIN_PASSWORD in environment variables.",
      },
      503
    );
  }

  const ipHash = hashIp(getClientIp(request));
  const rate = await checkRateLimit("admin-auth", ipHash, 10, 60_000);
  if (!rate.allowed) {
    return jsonResponse(
      { error: "Too many login attempts. Try again in a minute." },
      429,
      { "Retry-After": String(rate.retryAfterSec || 60) }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const password = typeof body?.password === "string" ? body.password : "";
  if (!password || !timingSafeCompare(password, configuredPassword)) {
    return jsonResponse({ error: "Invalid organiser credentials." }, 401);
  }

  const token = signSessionToken();
  return jsonResponse(
    { ok: true, authenticated: true },
    200,
    { "Set-Cookie": buildSessionCookie(token, request) }
  );
}
