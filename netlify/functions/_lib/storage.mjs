import { getStore } from "@netlify/blobs";
import fs from "node:fs/promises";
import path from "node:path";

const SUBMISSIONS_STORE = "operation-blackout-submissions";
const RATELIMIT_STORE = "operation-blackout-ratelimit";

/**
 * Local file-backed fallback ONLY when explicitly enabled for offline unit/E2E runs
 * outside Netlify runtime (LOCAL_FILE_STORE=true). Production always uses Netlify Blobs.
 */
function getLocalDir(storeName) {
  return path.join(process.cwd(), ".local-blobs", storeName);
}

async function createLocalStore(storeName) {
  const baseDir = getLocalDir(storeName);
  await fs.mkdir(baseDir, { recursive: true });
  return {
    async get(key, opts = {}) {
      const safe = encodeURIComponent(key);
      try {
        const raw = await fs.readFile(path.join(baseDir, safe), "utf8");
        return opts.type === "json" ? JSON.parse(raw) : raw;
      } catch {
        return null;
      }
    },
    async setJSON(key, value) {
      const safe = encodeURIComponent(key);
      await fs.writeFile(
        path.join(baseDir, safe),
        JSON.stringify(value),
        "utf8"
      );
    },
    async delete(key) {
      const safe = encodeURIComponent(key);
      await fs.rm(path.join(baseDir, safe), { force: true });
    },
    async list({ prefix = "" } = {}) {
      const files = await fs.readdir(baseDir);
      const blobs = files
        .map((f) => decodeURIComponent(f))
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key }));
      return { blobs };
    },
  };
}

async function getBlobStore(name) {
  if (process.env.LOCAL_FILE_STORE === "true") {
    return createLocalStore(name);
  }
  return getStore({ name, consistency: "strong" });
}

export async function checkRateLimit(bucket, ipHash, maxRequests, windowMs) {
  try {
    const store = await getBlobStore(RATELIMIT_STORE);
    const key = `rl:${bucket}:${ipHash}`;
    const now = Date.now();
    const existing = await store.get(key, { type: "json" });

    if (!existing || now - existing.windowStart > windowMs) {
      await store.setJSON(key, { count: 1, windowStart: now });
      return { allowed: true, remaining: maxRequests - 1 };
    }

    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(
          (existing.windowStart + windowMs - now) / 1000
        ),
      };
    }

    await store.setJSON(key, {
      count: existing.count + 1,
      windowStart: existing.windowStart,
    });
    return { allowed: true, remaining: maxRequests - (existing.count + 1) };
  } catch (err) {
    // Fail open on rate-limiter storage error rather than blocking legitimate participants
    console.warn("Rate limit check warning:", err?.message);
    return { allowed: true, remaining: maxRequests };
  }
}

export async function getByIdempotencyKey(idempotencyKey) {
  const store = await getBlobStore(SUBMISSIONS_STORE);
  return store.get(`idem:${idempotencyKey}`, { type: "json" });
}

export async function saveSubmission(record, idempotencyKey, normalizedRoll) {
  const store = await getBlobStore(SUBMISSIONS_STORE);

  // Check if roll number was already submitted previously
  const rollKey = `roll:${normalizedRoll}`;
  const existingRollRefs = (await store.get(rollKey, { type: "json" })) || [];
  const isDuplicateRoll = existingRollRefs.length > 0;

  const fullRecord = {
    ...record,
    isDuplicateRoll,
    previousSubmissionsForRoll: existingRollRefs,
  };

  await store.setJSON(`sub:${record.referenceId}`, fullRecord);
  await store.setJSON(`idem:${idempotencyKey}`, {
    referenceId: record.referenceId,
    submittedAt: record.submittedAt,
  });
  await store.setJSON(rollKey, [...existingRollRefs, record.referenceId]);

  return fullRecord;
}

export async function getSubmission(referenceId) {
  const store = await getBlobStore(SUBMISSIONS_STORE);
  return store.get(`sub:${referenceId}`, { type: "json" });
}

export async function updateSubmission(referenceId, patch) {
  const store = await getBlobStore(SUBMISSIONS_STORE);
  const existing = await store.get(`sub:${referenceId}`, { type: "json" });
  if (!existing) return null;
  const updated = { ...existing, ...patch };
  await store.setJSON(`sub:${referenceId}`, updated);
  return updated;
}

export async function listSubmissions() {
  const store = await getBlobStore(SUBMISSIONS_STORE);
  const { blobs } = await store.list({ prefix: "sub:" });
  const records = await Promise.all(
    blobs.map((b) => store.get(b.key, { type: "json" }))
  );
  return records
    .filter(Boolean)
    .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
}

export async function deleteSubmission(referenceId) {
  const store = await getBlobStore(SUBMISSIONS_STORE);
  const existing = await store.get(`sub:${referenceId}`, { type: "json" });
  if (!existing) return false;

  await store.delete(`sub:${referenceId}`);
  if (existing.idempotencyKey) {
    await store.delete(`idem:${existing.idempotencyKey}`);
  }
  if (existing.normalizedRoll) {
    const rollKey = `roll:${existing.normalizedRoll}`;
    const refs = (await store.get(rollKey, { type: "json" })) || [];
    const next = refs.filter((r) => r !== referenceId);
    if (next.length === 0) {
      await store.delete(rollKey);
    } else {
      await store.setJSON(rollKey, next);
    }
  }
  return true;
}

export async function revokeSessionJti(jti, exp) {
  if (!jti) return;
  const store = await getBlobStore(RATELIMIT_STORE);
  await store.setJSON(`revoked:${jti}`, { exp: exp || 0 });
}

export async function isSessionJtiRevoked(jti) {
  if (!jti) return false;
  try {
    const store = await getBlobStore(RATELIMIT_STORE);
    const entry = await store.get(`revoked:${jti}`, { type: "json" });
    return Boolean(entry);
  } catch {
    return false;
  }
}
