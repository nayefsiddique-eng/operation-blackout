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
import {
  checkRateLimit,
  isSessionJtiRevoked,
  revokeSessionJti,
} from "./_lib/storage.mjs";

export default async function handler(request) {
  if (request.method === "GET") {
    const session = getAdminSession(request);
    const active = Boolean(session) && !(await isSessionJtiRevoked(session?.jti));
    return jsonResponse({ authenticated: active });
  }

  if (request.method === "DELETE") {
    const session = getAdminSession(request);
    if (session?.jti) {
      await revokeSessionJti(session.jti, session.exp);
    }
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
    const text = await request.text();
    if (text.length > 16_384) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }
    body = JSON.parse(text);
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
