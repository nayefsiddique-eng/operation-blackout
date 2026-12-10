import assert from "node:assert/strict";

process.env.LOCAL_FILE_STORE = "true";
process.env.ADMIN_PASSWORD = "test-admin-password-123";
process.env.ADMIN_SESSION_SECRET = "test-session-secret-123";

import registerTeamHandler from "../netlify/functions/register-team.mjs";
import teamAvailabilityHandler from "../netlify/functions/team-availability.mjs";
import adminAuthHandler from "../netlify/functions/admin-auth.mjs";
import adminTeamsHandler from "../netlify/functions/admin-teams.mjs";

const uid = Date.now().toString(36);
const mkMember = (idx, suffix = "") => ({
  fullName: `Agent ${idx} ${suffix}`.trim(),
  rollNumber: `ROLL-${uid}-${idx}${suffix}`,
  branch: "CSE",
  year: "3rd Year",
});

async function postRegister(payload) {
  const req = new Request("http://localhost/api/register-team", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const res = await registerTeamHandler(req);
  const data = await res.json();
  return { status: res.status, data };
}

async function run() {
  const createdIds = [];
  const teamA = `Phantom Squad ${uid}`;
  const m1 = mkMember(1);
  const m2 = mkMember(2);
  const m3 = mkMember(3);

  // 1. New team with three distinct members -> ACCEPTED
  const r1 = await postRegister({
    teamName: teamA,
    members: [m1, m2, m3],
    idempotencyKey: `idem-a-${uid}`,
  });
  assert.equal(r1.status, 201);
  assert.equal(r1.data.ok, true);
  assert.match(r1.data.registrationId, /^OB-TEAM-[A-F0-9]{8}$/);
  assert.equal(
    r1.data.message,
    "Your team has been successfully registered! Your registration is complete, and no further submissions are required."
  );
  createdIds.push(r1.data.registrationId);

  // 2. Same team name submitted again -> REJECTED
  const r2 = await postRegister({
    teamName: teamA,
    members: [mkMember(4), mkMember(5), mkMember(6)],
  });
  assert.equal(r2.status, 409);
  assert.equal(
    r2.data.error,
    "This team name has already been registered. Duplicate team names are not permitted."
  );

  // 3. Same team name with different capitalization -> REJECTED
  const r3 = await postRegister({
    teamName: teamA.toUpperCase(),
    members: [mkMember(4), mkMember(5), mkMember(6)],
  });
  assert.equal(r3.status, 409);

  // 4. Same team name with additional spaces -> REJECTED
  const r4 = await postRegister({
    teamName: `  Phantom   Squad   ${uid}  `,
    members: [mkMember(4), mkMember(5), mkMember(6)],
  });
  assert.equal(r4.status, 409);

  // 5. Same three members using a different team name -> REJECTED (and name NOT reserved!)
  const unreservedName = `Temp Unreserved ${uid}`;
  const r5 = await postRegister({
    teamName: unreservedName,
    members: [m1, m2, m3],
  });
  assert.equal(r5.status, 409);
  assert.equal(
    r5.data.error,
    "This team has already been registered. Only one submission per team is permitted."
  );
  const availCheck = await teamAvailabilityHandler(
    new Request(`http://localhost/api/team-availability?teamName=${encodeURIComponent(unreservedName)}`)
  );
  assert.equal((await availCheck.json()).available, true, "Rejected duplicate team must NOT reserve team name");

  // 6. Same members registered in a different order -> REJECTED
  const r6 = await postRegister({
    teamName: `Reordered Team ${uid}`,
    members: [m3, m1, m2],
  });
  assert.equal(r6.status, 409);

  // 7. Team with fewer than three members -> REJECTED
  const r7 = await postRegister({
    teamName: `Two Member Team ${uid}`,
    members: [mkMember(7), mkMember(8)],
  });
  assert.equal(r7.status, 400);
  assert.equal(r7.data.error, "Please provide the details of all three team members.");

  // 8. Team with more than three members -> REJECTED
  const r8 = await postRegister({
    teamName: `Four Member Team ${uid}`,
    members: [mkMember(7), mkMember(8), mkMember(9), mkMember(10)],
  });
  assert.equal(r8.status, 400);

  // 9. Duplicate participant within the same team -> REJECTED
  const r9 = await postRegister({
    teamName: `Dup Member Team ${uid}`,
    members: [mkMember(7), mkMember(7), mkMember(8)],
  });
  assert.equal(r9.status, 400);

  // 10. Simultaneous duplicate submissions -> ONLY ONE ACCEPTED
  const raceName = `Race Team ${uid}`;
  const raceMembers = [mkMember(11), mkMember(12), mkMember(13)];
  const raceResults = await Promise.all([
    postRegister({ teamName: raceName, members: raceMembers }),
    postRegister({ teamName: raceName, members: raceMembers }),
    postRegister({ teamName: raceName, members: raceMembers }),
    postRegister({ teamName: raceName, members: raceMembers }),
    postRegister({ teamName: raceName, members: raceMembers }),
  ]);
  const successes = raceResults.filter((r) => r.status === 201);
  const conflicts = raceResults.filter((r) => r.status === 409);
  assert.equal(successes.length, 1, "Exactly one concurrent request must succeed");
  assert.equal(conflicts.length, 4, "All other concurrent requests must be rejected");
  createdIds.push(successes[0].data.registrationId);

  // 11. Repeated clicks (same idempotencyKey) -> ONLY ONE REGISTRATION CREATED
  const idemClick = `click-idem-${uid}`;
  const clickTeam = `Click Team ${uid}`;
  const c1 = await postRegister({
    teamName: clickTeam,
    members: [mkMember(14), mkMember(15), mkMember(16)],
    idempotencyKey: idemClick,
  });
  const c2 = await postRegister({
    teamName: clickTeam,
    members: [mkMember(14), mkMember(15), mkMember(16)],
    idempotencyKey: idemClick,
  });
  assert.equal(c1.status, 201);
  assert.equal(c2.status, 200);
  assert.equal(c2.data.duplicate, true);
  assert.equal(c2.data.registrationId, c1.data.registrationId);
  createdIds.push(c1.data.registrationId);

  // 12. Failed submission followed by valid retry with same team name -> ACCEPTED
  const retryName = `Retry Valid Team ${uid}`;
  const failAttempt = await postRegister({
    teamName: retryName,
    members: [mkMember(17), mkMember(18)], // incomplete -> fails
  });
  assert.equal(failAttempt.status, 400);
  const validRetry = await postRegister({
    teamName: retryName,
    members: [mkMember(17), mkMember(18), mkMember(19)],
  });
  assert.equal(validRetry.status, 201);
  createdIds.push(validRetry.data.registrationId);

  // 13. New team with unique details + verify Admin Teams API & CSV
  const loginRes = await adminAuthHandler(
    new Request("http://localhost/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }),
    })
  );
  const cookie = loginRes.headers.get("set-cookie");
  const teamsRes = await adminTeamsHandler(
    new Request("http://localhost/api/admin/teams", { headers: { cookie } })
  );
  const teamsBody = await teamsRes.json();
  assert.ok(teamsBody.stats.totalTeams >= 4);
  assert.equal(teamsBody.stats.totalParticipants, teamsBody.stats.totalTeams * 3);

  const csvRes = await adminTeamsHandler(
    new Request("http://localhost/api/admin/teams?format=csv", { headers: { cookie } })
  );
  const csvText = await csvRes.text();
  assert.ok(csvText.includes("Registration ID,Team Name,Status,Registered At,Member 1 Name"));
  assert.ok(csvText.includes(teamA));

  // Cleanup test teams
  for (const id of createdIds) {
    await adminTeamsHandler(
      new Request("http://localhost/api/admin/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ action: "delete", registrationId: id }),
      })
    );
  }

  console.log("ALL 13 TEAM REGISTRATION & CONCURRENCY TESTS PASSED");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
