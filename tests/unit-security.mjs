import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.LOCAL_FILE_STORE = "true";
process.env.ADMIN_PASSWORD = "test-admin-password-123";
process.env.ADMIN_SESSION_SECRET = "test-session-secret-123";

import { PUBLIC_QUESTIONS, evaluateAnswers } from "../netlify/functions/_lib/questions.mjs";
import { buildSubmissionEmail } from "../netlify/functions/_lib/email.mjs";
import { csvEscape, sanitizeText } from "../netlify/functions/_lib/security.mjs";
import submitHandler from "../netlify/functions/submit.mjs";
import registerTeamHandler from "../netlify/functions/register-team.mjs";
import adminSubmissionsHandler from "../netlify/functions/admin-submissions.mjs";
import adminTeamsHandler from "../netlify/functions/admin-teams.mjs";
import adminAuthHandler from "../netlify/functions/admin-auth.mjs";

async function run() {
  // 1. Verify 15 questions preserved and public questions contain NO correctIndex
  assert.equal(PUBLIC_QUESTIONS.length, 15);
  for (const q of PUBLIC_QUESTIONS) {
    assert.equal("correctIndex" in q, false, "correctIndex must not be in PUBLIC_QUESTIONS");
    assert.equal(q.options.length, 4);
  }

  // 2. Verify no answer key strings or secrets in public/
  const publicFiles = fs.readdirSync("public").filter((f) => /\.(html|js|css)$/.test(f));
  for (const file of publicFiles) {
    const content = fs.readFileSync(path.join("public", file), "utf8");
    assert.equal(content.includes("correctIndex"), false, `${file} leaked correctIndex`);
    assert.equal(content.includes("ANSWER_KEY"), false, `${file} leaked ANSWER_KEY`);
    assert.equal(content.includes("RESEND_API_KEY"), false, `${file} leaked RESEND_API_KEY`);
  }

  // 3. Verify scoring: 15/15, 0/15, and mixed
  const allCorrect = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2];
  const eval15 = evaluateAnswers(allCorrect);
  assert.equal(eval15.score, 15);
  assert.equal(eval15.percentage, 100);

  const allWrong = allCorrect.map((c) => (c + 1) % 4);
  const eval0 = evaluateAnswers(allWrong);
  assert.equal(eval0.score, 0);
  assert.equal(eval0.percentage, 0);

  const mixed = allCorrect.map((c, idx) => (idx < 9 ? c : (c + 1) % 4));
  const evalMixed = evaluateAnswers(mixed);
  assert.equal(evalMixed.score, 9);
  assert.equal(evalMixed.percentage, 60);

  // 4. Verify XSS & CSV formula injection protection
  assert.equal(sanitizeText("<script>alert(1)</script>"), "scriptalert(1)/script");
  assert.equal(csvEscape("=CMD('calc')"), "'=CMD('calc')");

  // 5. Verify server-side submit requires team registration, ignores client score tampering & enforces idempotency
  const ts = Date.now();
  const regRes = await registerTeamHandler(
    new Request("http://localhost/api/register-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        teamName: `UnitTeam ${ts}`,
        idempotencyKey: `unit-team-${ts}`,
        members: [
          { fullName: "Unit Test Agent", rollNumber: `UNIT-1-${ts}` },
          { rollNumber: `UNIT-2-${ts}` },
          { rollNumber: `UNIT-3-${ts}` },
        ],
      }),
    })
  );
  assert.equal(regRes.status, 201);
  const regBody = await regRes.json();

  const idemKey = `unit-test-${ts}`;
  const req1 = new Request("http://localhost/api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      registrationId: regBody.registrationId,
      accessCode: regBody.accessCode,
      fullName: `UnitTeam ${ts} - Unit Test Agent`,
      rollNumber: `UNIT-1-${ts}`,
      branch: "",
      year: "",
      answers: allWrong,
      score: 15, // tampered score!
      percentage: 100,
      idempotencyKey: idemKey,
    }),
  });
  const res1 = await submitHandler(req1);
  assert.equal(res1.status, 201);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.match(body1.referenceId, /^OB-[A-F0-9]{8}$/);
  assert.equal("score" in body1, false, "Participant response must not expose score");

  // Duplicate idempotency key returns same referenceId
  const reqDup = new Request("http://localhost/api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      registrationId: regBody.registrationId,
      accessCode: regBody.accessCode,
      fullName: `UnitTeam ${ts} - Unit Test Agent`,
      rollNumber: `UNIT-1-${ts}`,
      branch: "",
      year: "",
      answers: allWrong,
      idempotencyKey: idemKey,
    }),
  });
  const resDup = await submitHandler(reqDup);
  const bodyDup = await resDup.json();
  assert.equal(bodyDup.duplicate, true);
  assert.equal(bodyDup.referenceId, body1.referenceId);

  // 6. Verify unauthorised admin access is blocked (401)
  const unauthRes = await adminSubmissionsHandler(
    new Request("http://localhost/api/admin/submissions")
  );
  assert.equal(unauthRes.status, 401);

  // 7. Verify admin auth + stored score is 0/15 (tampered 15 ignored) + email format
  const loginRes = await adminAuthHandler(
    new Request("http://localhost/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }),
    })
  );
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get("set-cookie");
  assert.ok(cookie && cookie.includes("ob_admin_session="));

  const authListRes = await adminSubmissionsHandler(
    new Request("http://localhost/api/admin/submissions", {
      headers: { cookie },
    })
  );
  assert.equal(authListRes.status, 200);
  const listBody = await authListRes.json();
  const saved = listBody.submissions.find((s) => s.referenceId === body1.referenceId);
  assert.ok(saved);
  assert.equal(saved.score, 0, "Tampered client score must be ignored");

  // Verify email format contains all required sections and 15 questions
  const email = buildSubmissionEmail(saved);
  assert.equal(
    email.subject,
    `[OPERATION BLACKOUT] Assessment Submission | ${saved.fullName} | ${saved.rollNumber}`
  );
  assert.ok(email.text.includes("PARTICIPANT INFORMATION"));
  assert.ok(email.text.includes("ASSESSMENT RESULTS"));
  assert.ok(email.text.includes("DETAILED RESPONSE REPORT"));
  assert.ok(email.text.includes("Q15."));

  // Clean up unit test record
  await adminSubmissionsHandler(
    new Request("http://localhost/api/admin/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ action: "delete", referenceId: body1.referenceId }),
    })
  );

  console.log("ALL UNIT & SECURITY TESTS PASSED");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
