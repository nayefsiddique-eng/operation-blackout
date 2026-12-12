import crypto from "node:crypto";

const SESSION_COOKIE_NAME = "ob_admin_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours

/**
 * Sanitizes a user-supplied string to strip control characters and HTML-unsafe characters.
 */
export function sanitizeText(value, maxLen = 120) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Normalizes a roll number for duplicate detection without altering display value.
 */
export function normalizeRollNumber(rollNumber) {
  return sanitizeText(rollNumber, 40).toUpperCase().replace(/\s+/g, "");
}

/**
 * Generates a unique Operation Blackout submission reference ID (e.g. OB-A3F9C21B).
 */
export function generateReferenceId() {
  return `OB-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Hashes client IP with a salt for privacy-preserving rate limiting.
 */
export function hashIp(ip) {
  const salt = process.env.ADMIN_SESSION_SECRET || "ob-default-rate-salt";
  return crypto
    .createHmac("sha256", salt)
    .update(String(ip || "unknown"))
    .digest("hex")
    .slice(0, 24);
}

/**
 * Extracts client IP from Netlify / standard proxy headers.
 */
export function getClientIp(request) {
  return (
    request.headers.get("x-nf-client-connection-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("client-ip") ||
    "unknown"
  );
}

/**
 * Timing-safe string comparison using SHA-256 digests to avoid length leaks.
 */
export function timingSafeCompare(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getSessionSecret() {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || null;
}

/**
 * Signs an admin session token using HMAC-SHA256.
 */
export function signSessionToken() {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error("Admin session signing secret is not configured.");
  }
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      role: "organiser",
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
      jti: crypto.randomBytes(8).toString("hex"),
    })
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  return `${payload}.${sig}`;
}

/**
 * Verifies an admin session token. Returns decoded payload or null.
 */
export function verifySessionToken(token) {
  const secret = getSessionSecret();
  if (!secret) return null;
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  if (!timingSafeCompare(sig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );
    const now = Math.floor(Date.now() / 1000);
    if (decoded.role !== "organiser" || typeof decoded.exp !== "number") {
      return null;
    }
    if (decoded.exp < now) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function getAdminSession(request) {
  const cookies = parseCookies(request.headers.get("cookie") || "");
  const token = cookies[SESSION_COOKIE_NAME];
  return verifySessionToken(token);
}

export function buildSessionCookie(token, request) {
  const url = new URL(request.url);
  const isHttps =
    url.protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildLogoutCookie(request) {
  const url = new URL(request.url);
  const isHttps =
    url.protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

/**
 * Escapes a value for RFC-4180 CSV and neutralizes spreadsheet formula injection.
 */
export function csvEscape(value) {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}
