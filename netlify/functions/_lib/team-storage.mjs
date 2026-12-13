import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { normalizeRollNumber, timingSafeCompare } from "./security.mjs";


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
  return getStore({ name: TEAMS_STORE, consistency: "strong" });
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

const MESSAGES = {
  AVAILABLE: "Team name is available.",
  REGISTERED: "This team is already registered.",
  SUBMITTED:
    "This team has already completed today's assessment. Multiple attempts are not permitted.",
  MEMBER_CONFLICT:
    "One or more team members are already registered for today's assessment.",
};

export function hashAccessCode(code) {
  const clean = typeof code === "string" ? code.trim().toUpperCase() : "";
  return crypto.createHash("sha256").update(clean).digest("hex");
}

export function verifyTeamAccessCode(team, accessCode) {
  if (!team?.accessCodeHash) return true;
  if (typeof accessCode !== "string" || accessCode.trim().length < 6) return false;
  return timingSafeCompare(hashAccessCode(accessCode), team.accessCodeHash);
}
export async function getTeamByRegistrationId(registrationId) {
  if (!registrationId) return null;
  const store = await getTeamStore();
  return store.get(`team:${registrationId}`, { type: "json" });
}

async function findLegacyTeamByRoll(store, normRoll) {
  const { blobs } = await store.list({ prefix: "team:" });
  for (const b of blobs) {
    const team = await store.get(b.key, { type: "json" });
    if (
      team &&
      Array.isArray(team.members) &&
      team.members.some((m) => normalizeRollNumber(m.rollNumber) === normRoll)
    ) {
      return team;
    }
  }
  return null;
}

export async function isTeamNameAvailable(teamName) {
  return checkTeamAvailability({ teamName, rollNumbers: [] });
}

export async function checkTeamAvailability({ teamName = "", rollNumbers = [] } = {}) {
  const store = await getTeamStore();
  const normalized = normalizeTeamName(teamName);
  const cleanRolls = Array.isArray(rollNumbers)
    ? rollNumbers.map((r) => normalizeRollNumber(r)).filter((r) => r.length >= 2)
    : [];

  let matchedTeam = null;
  if (normalized.length >= 2) {
    const nameLock = await store.get(`teamname:${normalized}`, { type: "json" });
    if (nameLock?.registrationId) {
      matchedTeam = await store.get(`team:${nameLock.registrationId}`, { type: "json" });
      if (!matchedTeam) {
        matchedTeam = { registrationId: nameLock.registrationId, status: nameLock.status || "REGISTERED" };
      }
    } else if (nameLock) {
      matchedTeam = { status: nameLock.status || "REGISTERED" };
    }
  }

  let conflictTeam = null;
  for (const normRoll of cleanRolls) {
    const rollLock = await store.get(`memberroll:${normRoll}`, { type: "json" });
    let rollTeam = null;
    if (rollLock?.registrationId) {
      rollTeam = await store.get(`team:${rollLock.registrationId}`, { type: "json" });
      if (!rollTeam) {
        rollTeam = { registrationId: rollLock.registrationId, status: rollLock.status || "REGISTERED" };
      }
    } else {
      rollTeam = await findLegacyTeamByRoll(store, normRoll);
    }
    if (rollTeam) {
      if (!matchedTeam || rollTeam.registrationId !== matchedTeam.registrationId) {
        conflictTeam = rollTeam;
        break;
      }
    }
  }

  if (conflictTeam) {
    return {
      available: false,
      status: "CONFLICT",
      normalizedTeamName: normalized,
      message: MESSAGES.MEMBER_CONFLICT,
    };
  }

  if (matchedTeam) {
    const isSubmitted = matchedTeam.status === "SUBMITTED";
    return {
      available: false,
      status: isSubmitted ? "SUBMITTED" : "REGISTERED",
      normalizedTeamName: normalized,
      message: isSubmitted ? MESSAGES.SUBMITTED : MESSAGES.REGISTERED,
    };
  }

  if (normalized.length < 2 && cleanRolls.length === 0) {
    return {
      available: false,
      status: "INVALID",
      normalizedTeamName: normalized,
      message: "Team name must be at least 2 characters.",
    };
  }

  return {
    available: true,
    status: "AVAILABLE",
    normalizedTeamName: normalized,
    message: MESSAGES.AVAILABLE,
  };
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
    { registrationId, registeredAt, status: "REGISTERED" },
    { onlyIfNew: true }
  );
  if (!nameLock?.modified) {
    const existingLock = await store.get(nameKey, { type: "json" });
    const existingTeam = existingLock?.registrationId
      ? await store.get(`team:${existingLock.registrationId}`, { type: "json" })
      : null;
    const isSubmitted = existingTeam?.status === "SUBMITTED" || existingLock?.status === "SUBMITTED";
    return {
      ok: false,
      code: isSubmitted ? "ALREADY_SUBMITTED" : "DUPLICATE_TEAM_NAME",
      status: 409,
      error: isSubmitted ? MESSAGES.SUBMITTED : MESSAGES.REGISTERED,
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
    await store.delete(nameKey);
    return {
      ok: false,
      code: "DUPLICATE_TEAM_MEMBERS",
      status: 409,
      error: MESSAGES.MEMBER_CONFLICT,
    };
  }

  // 2b. Atomic lock on each individual member roll number (+ legacy team check)
  const acquiredRollKeys = [];
  for (const m of members) {
    const normRoll = normalizeRollNumber(m.rollNumber);
    const rollKey = `memberroll:${normRoll}`;
    const rollLock = await store.setJSON(
      rollKey,
      { registrationId, normalizedTeamName, registeredAt, status: "REGISTERED" },
      { onlyIfNew: true }
    );
    const legacyConflict = !rollLock?.modified ? null : await findLegacyTeamByRoll(store, normRoll);
    if (!rollLock?.modified || legacyConflict) {
      if (rollLock?.modified) {
        await store.delete(rollKey);
      }
      await Promise.allSettled([
        store.delete(nameKey),
        store.delete(memberKey),
        ...acquiredRollKeys.map((k) => store.delete(k)),
      ]);
      return {
        ok: false,
        code: "MEMBER_ALREADY_REGISTERED",
        status: 409,
        error: MESSAGES.MEMBER_CONFLICT,
      };
    }
    acquiredRollKeys.push(rollKey);
  }

  // 3. Persist the team record (roll back all locks if persistence fails)
  const accessCode = `OB-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const accessCodeHash = hashAccessCode(accessCode);
  const record = {
    registrationId,
    accessCodeHash,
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
      ...acquiredRollKeys.map((k) => store.delete(k)),
    ]);
    throw err;
  }

  return { ok: true, record, accessCode };
}

export async function acquireTeamSubmissionLock({
  registrationId,
  referenceId,
  submittedAt,
}) {
  const store = await getTeamStore();
  const team = await store.get(`team:${registrationId}`, { type: "json" });
  if (!team) {
    return {
      ok: false,
      status: 403,
      code: "TEAM_NOT_REGISTERED",
      error: "Valid team registration is required before submitting this assessment.",
    };
  }
  if (team.status === "SUBMITTED") {
    return {
      ok: false,
      status: 409,
      code: "ALREADY_SUBMITTED",
      error: MESSAGES.SUBMITTED,
    };
  }

  const teamSubKey = `teamsub:${registrationId}`;
  const teamLock = await store.setJSON(
    teamSubKey,
    { registrationId, referenceId, submittedAt },
    { onlyIfNew: true }
  );
  if (!teamLock?.modified) {
    return {
      ok: false,
      status: 409,
      code: "ALREADY_SUBMITTED",
      error: MESSAGES.SUBMITTED,
    };
  }

  const acquiredRollSubKeys = [];
  for (const m of team.members || []) {
    const normRoll = m.normalizedRoll || normalizeRollNumber(m.rollNumber);
    const rollSubKey = `rollsub:${normRoll}`;
    const rLock = await store.setJSON(
      rollSubKey,
      { registrationId, referenceId, submittedAt },
      { onlyIfNew: true }
    );
    if (!rLock?.modified) {
      await Promise.allSettled([
        store.delete(teamSubKey),
        ...acquiredRollSubKeys.map((k) => store.delete(k)),
      ]);
      return {
        ok: false,
        status: 409,
        code: "ALREADY_SUBMITTED",
        error: MESSAGES.SUBMITTED,
      };
    }
    acquiredRollSubKeys.push(rollSubKey);
  }

  return { ok: true, team, acquiredRollSubKeys };
}

export async function releaseTeamSubmissionLock({
  registrationId,
  acquiredRollSubKeys = [],
}) {
  const store = await getTeamStore();
  await Promise.allSettled([
    store.delete(`teamsub:${registrationId}`),
    ...acquiredRollSubKeys.map((k) => store.delete(k)),
  ]);
}

export async function markTeamSubmitted(registrationId, referenceId, submittedAt) {
  const store = await getTeamStore();
  const team = await store.get(`team:${registrationId}`, { type: "json" });
  if (!team) return null;
  const updated = {
    ...team,
    status: "SUBMITTED",
    submissionReferenceId: referenceId,
    submittedAt,
  };
  await store.setJSON(`team:${registrationId}`, updated);
  await store.setJSON(`teamname:${team.normalizedTeamName}`, {
    registrationId,
    registeredAt: team.registeredAt,
    status: "SUBMITTED",
    submissionReferenceId: referenceId,
  });
  for (const m of team.members || []) {
    const normRoll = m.normalizedRoll || normalizeRollNumber(m.rollNumber);
    await store.setJSON(`memberroll:${normRoll}`, {
      registrationId,
      normalizedTeamName: team.normalizedTeamName,
      registeredAt: team.registeredAt,
      status: "SUBMITTED",
      submissionReferenceId: referenceId,
    });
  }
  return updated;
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
  await store.delete(`teamsub:${registrationId}`);
  for (const m of existing.members || []) {
    const normRoll = m.normalizedRoll || normalizeRollNumber(m.rollNumber);
    await store.delete(`memberroll:${normRoll}`);
    await store.delete(`rollsub:${normRoll}`);
  }
  if (existing.idempotencyKey) {
    await store.delete(`idemteam:${existing.idempotencyKey}`);
  }
  return true;
}

