import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { normalizeRollNumber } from "./security.mjs";

const TEAMS_STORE = "operation-blackout-teams";

function getLocalDir(storeName) {
  return path.join(process.cwd(), ".local-blobs", storeName);
}

async function createLocalTeamStore(storeName) {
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
    async setJSON(key, value, opts = {}) {
      const safe = encodeURIComponent(key);
      const filePath = path.join(baseDir, safe);
      const payload = JSON.stringify(value);
      if (opts.onlyIfNew) {
        try {
          await fs.writeFile(filePath, payload, { encoding: "utf8", flag: "wx" });
          return { modified: true };
        } catch (err) {
          if (err && err.code === "EEXIST") {
            return { modified: false };
          }
          throw err;
        }
      }
      await fs.writeFile(filePath, payload, "utf8");
      return { modified: true };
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

async function getTeamStore() {
  if (process.env.LOCAL_FILE_STORE === "true") {
    return createLocalTeamStore(TEAMS_STORE);
  }
  return getStore(TEAMS_STORE);
}

export function normalizeTeamName(name) {
  if (typeof name !== "string") return "";
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function computeCanonicalMembershipKey(members) {
  const sortedRolls = members
    .map((m) => normalizeRollNumber(m.rollNumber))
    .sort();
  return crypto
    .createHash("sha256")
    .update(sortedRolls.join("|"))
    .digest("hex");
}

export async function isTeamNameAvailable(teamName) {
  const normalized = normalizeTeamName(teamName);
  if (normalized.length < 2) return { available: false, normalized };
  const store = await getTeamStore();
  const existing = await store.get(`teamname:${normalized}`, { type: "json" });
  return { available: !existing, normalized };
}

export async function getTeamByIdempotencyKey(idempotencyKey) {
  if (!idempotencyKey) return null;
  const store = await getTeamStore();
  return store.get(`idemteam:${idempotencyKey}`, { type: "json" });
}

/**
 * Atomically registers a 3-member team with database-level uniqueness locks
 * on both normalized team name and canonical order-independent membership.
 * Failed/duplicate attempts never reserve a team name.
 */
export async function registerTeamAtomic({
  teamName,
  members,
  idempotencyKey,
}) {
  const store = await getTeamStore();
  const normalizedTeamName = normalizeTeamName(teamName);
  const canonicalMemberKey = computeCanonicalMembershipKey(members);
  const registrationId = `OB-TEAM-${crypto
    .randomBytes(4)
    .toString("hex")
    .toUpperCase()}`;
  const registeredAt = new Date().toISOString();

  // 1. Atomic lock on normalized team name (onlyIfNew: true)
  const nameKey = `teamname:${normalizedTeamName}`;
  const nameLock = await store.setJSON(
    nameKey,
    { registrationId, registeredAt },
    { onlyIfNew: true }
  );
  if (!nameLock?.modified) {
    return {
      ok: false,
      code: "DUPLICATE_TEAM_NAME",
      status: 409,
      error:
        "This team name has already been registered. Duplicate team names are not permitted.",
    };
  }

  // 2. Atomic lock on canonical order-independent 3-member set
  const memberKey = `teammembers:${canonicalMemberKey}`;
  const memberLock = await store.setJSON(
    memberKey,
    { registrationId, normalizedTeamName, registeredAt },
    { onlyIfNew: true }
  );
  if (!memberLock?.modified) {
    // Rollback team name reservation so rejected duplicate does not reserve the name
    await store.delete(nameKey);
    return {
      ok: false,
      code: "DUPLICATE_TEAM_MEMBERS",
      status: 409,
      error:
        "This team has already been registered. Only one submission per team is permitted.",
    };
  }

  // 3. Persist the team record (roll back locks if persistence fails)
  const record = {
    registrationId,
    teamName: teamName.trim().replace(/\s+/g, " "),
    normalizedTeamName,
    canonicalMemberKey,
    members: members.map((m) => ({
      fullName: m.fullName,
      rollNumber: m.rollNumber,
      normalizedRoll: normalizeRollNumber(m.rollNumber),
      branch: m.branch,
      year: m.year,
    })),
    registeredAt,
    status: "REGISTERED",
    idempotencyKey,
  };

  try {
    await store.setJSON(`team:${registrationId}`, record);
    if (idempotencyKey) {
      await store.setJSON(`idemteam:${idempotencyKey}`, {
        registrationId,
        teamName: record.teamName,
        registeredAt,
      });
    }
  } catch (err) {
    await Promise.allSettled([
      store.delete(nameKey),
      store.delete(memberKey),
      store.delete(`team:${registrationId}`),
    ]);
    throw err;
  }

  return { ok: true, record };
}

export async function listTeams() {
  const store = await getTeamStore();
  const { blobs } = await store.list({ prefix: "team:" });
  const records = await Promise.all(
    blobs.map((b) => store.get(b.key, { type: "json" }))
  );
  return records
    .filter(Boolean)
    .sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt));
}

export async function deleteTeamForTest(registrationId) {
  const store = await getTeamStore();
  const existing = await store.get(`team:${registrationId}`, { type: "json" });
  if (!existing) return false;
  await store.delete(`team:${registrationId}`);
  await store.delete(`teamname:${existing.normalizedTeamName}`);
  await store.delete(`teammembers:${existing.canonicalMemberKey}`);
  if (existing.idempotencyKey) {
    await store.delete(`idemteam:${existing.idempotencyKey}`);
  }
  return true;
}
