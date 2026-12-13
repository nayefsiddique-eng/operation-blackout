import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";

process.env.LOCAL_FILE_STORE = "true";
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "test-admin-password-123";
process.env.ADMIN_SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET || "test-session-secret-123";

import questionsHandler from "../netlify/functions/questions.mjs";
import submitHandler from "../netlify/functions/submit.mjs";
import adminAuthHandler from "../netlify/functions/admin-auth.mjs";
import adminSubmissionsHandler from "../netlify/functions/admin-submissions.mjs";
import healthHandler from "../netlify/functions/health.mjs";
import teamAvailabilityHandler from "../netlify/functions/team-availability.mjs";
import registerTeamHandler from "../netlify/functions/register-team.mjs";
import teamResumeHandler from "../netlify/functions/team-resume.mjs";
import adminTeamsHandler from "../netlify/functions/admin-teams.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

const ROUTES = {
  "/api/questions": questionsHandler,
  "/api/submit": submitHandler,
  "/api/admin/auth": adminAuthHandler,
  "/api/admin/submissions": adminSubmissionsHandler,
  "/api/health": healthHandler,
  "/api/team-availability": teamAvailabilityHandler,
  "/api/register-team": registerTeamHandler,
  "/api/team-resume": teamResumeHandler,
  "/api/admin/teams": adminTeamsHandler,
};

const port = Number(process.env.PORT || 8888);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const fn = ROUTES[url.pathname];
    if (fn) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
      const webReq = new Request(url.toString(), {
        method: req.method,
        headers: req.headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
      });
      const webRes = await fn(webReq);
      res.writeHead(
        webRes.status,
        Object.fromEntries(webRes.headers.entries())
      );
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
      return;
    }

    let filePath = url.pathname === "/" ? "/index.html" : url.pathname;
    if (filePath === "/admin") filePath = "/admin.html";
    const resolved = path.join(process.cwd(), "public", filePath);
    if (!resolved.startsWith(path.join(process.cwd(), "public"))) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  } catch (err) {
    res.writeHead(404);
    res.end("Not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Local test server running on http://127.0.0.1:${port}`);
});
