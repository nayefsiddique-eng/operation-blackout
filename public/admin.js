const loginView = document.getElementById("admin-login-view");
const dashView = document.getElementById("admin-dashboard-view");
const logoutBtn = document.getElementById("btn-logout");
const loginError = document.getElementById("login-error");
const dialog = document.getElementById("inspect-dialog");

let allSubmissions = [];

function showLogin() {
  loginView.classList.remove("hidden");
  dashView.classList.add("hidden");
  logoutBtn.classList.add("hidden");
}

function showDashboard() {
  loginView.classList.add("hidden");
  dashView.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");
}

function statusPill(status) {
  const span = document.createElement("span");
  span.className = `status-pill status-${status || "unconfigured"}`;
  span.textContent = (status || "unconfigured").toUpperCase();
  return span;
}

function renderStats(stats) {
  const grid = document.getElementById("stats-grid");
  grid.innerHTML = "";
  const cards = [
    { label: "Total Submissions", val: stats.total },
    { label: "Average Score", val: `${stats.averageScore} / 15` },
    { label: "Duplicate Rolls", val: stats.duplicateCount },
    { label: "Email Accepted", val: stats.emailAccepted },
    { label: "Email Failed / Unconf", val: stats.emailFailed + stats.emailUnconfigured },
  ];
  cards.forEach((c) => {
    const div = document.createElement("div");
    div.className = "meta-item";
    const k = document.createElement("span");
    k.className = "meta-key";
    k.textContent = c.label;
    const v = document.createElement("span");
    v.className = "meta-val";
    v.textContent = String(c.val);
    div.append(k, v);
    grid.appendChild(div);
  });
}

function renderTable() {
  const query = document.getElementById("search-input").value.trim().toLowerCase();
  const sort = document.getElementById("sort-select").value;

  let rows = allSubmissions.filter((s) => {
    if (!query) return true;
    return [s.referenceId, s.fullName, s.rollNumber, s.branch]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });

  rows = [...rows].sort((a, b) => {
    if (sort === "score-desc") return b.score - a.score;
    if (sort === "score-asc") return a.score - b.score;
    if (sort === "roll-asc") return a.rollNumber.localeCompare(b.rollNumber);
    return new Date(b.submittedAt) - new Date(a.submittedAt);
  });

  const tbody = document.getElementById("submissions-tbody");
  tbody.innerHTML = "";

  if (rows.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.className = "empty-cell";
    td.textContent = "No matching submissions found.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  rows.forEach((s) => {
    const tr = document.createElement("tr");

    const tdRef = document.createElement("td");
    tdRef.className = "mono-cell";
    tdRef.textContent = s.referenceId;

    const tdName = document.createElement("td");
    tdName.textContent = s.fullName;

    const tdRoll = document.createElement("td");
    tdRoll.className = "mono-cell";
    tdRoll.textContent = s.rollNumber + " ";
    if (s.isDuplicateRoll) {
      const dup = document.createElement("span");
      dup.className = "status-pill status-failed";
      dup.textContent = "DUP";
      tdRoll.appendChild(dup);
    }

    const tdBranch = document.createElement("td");
    tdBranch.textContent = `${s.branch} (${s.year})`;

    const tdScore = document.createElement("td");
    tdScore.className = "mono-cell";
    tdScore.textContent = `${s.score}/15 (${s.percentage}%)`;

    const tdTime = document.createElement("td");
    tdTime.className = "mono-cell";
    tdTime.textContent = new Date(s.submittedAt).toLocaleString();

    const tdEmail = document.createElement("td");
    tdEmail.appendChild(statusPill(s.emailStatus));

    const tdActions = document.createElement("td");
    tdActions.className = "actions-cell";

    const btnInspect = document.createElement("button");
    btnInspect.type = "button";
    btnInspect.className = "btn btn-secondary btn-sm";
    btnInspect.textContent = "Inspect";
    btnInspect.addEventListener("click", () => openInspect(s));
    tdActions.appendChild(btnInspect);

    if (s.emailStatus !== "accepted") {
      const btnRetry = document.createElement("button");
      btnRetry.type = "button";
      btnRetry.className = "btn btn-primary btn-sm";
      btnRetry.textContent = "Retry Email";
      btnRetry.addEventListener("click", () => retryEmail(s.referenceId, btnRetry));
      tdActions.appendChild(btnRetry);
    }

    tr.append(tdRef, tdName, tdRoll, tdBranch, tdScore, tdTime, tdEmail, tdActions);
    tbody.appendChild(tr);
  });
}

function openInspect(s) {
  document.getElementById("inspect-ref").textContent = `${s.referenceId} // ${s.rollNumber}`;
  document.getElementById("inspect-title").textContent = `${s.fullName} — ${s.score}/15 (${s.percentage}%)`;

  const body = document.getElementById("inspect-body");
  body.innerHTML = "";

  const meta = document.createElement("p");
  meta.className = "panel-subtitle";
  meta.textContent = `Branch: ${s.branch} | Year: ${s.year} | Submitted: ${new Date(
    s.submittedAt
  ).toLocaleString()} | Email: ${s.emailStatus}${s.emailError ? ` (${s.emailError})` : ""}`;
  body.appendChild(meta);

  const list = document.createElement("div");
  list.className = "review-list";
  (s.breakdown || []).forEach((item) => {
    const row = document.createElement("div");
    row.className = `review-item ${item.isCorrect ? "" : "unanswered"}`;
    const left = document.createElement("div");

    const q = document.createElement("div");
    q.className = "review-q";
    q.textContent = `${String(item.questionNumber).padStart(2, "0")}. ${item.questionText}`;

    const a = document.createElement("div");
    a.className = "review-a";
    a.textContent = `Selected: ${item.selectedAnswer} | Correct: ${item.correctAnswer}`;

    left.append(q, a);
    const badge = document.createElement("span");
    badge.className = `status-pill ${item.isCorrect ? "status-accepted" : "status-failed"}`;
    badge.textContent = item.status.toUpperCase();

    row.append(left, badge);
    list.appendChild(row);
  });
  body.appendChild(list);
  dialog.showModal();
}

async function retryEmail(referenceId, btn) {
  btn.disabled = true;
  btn.textContent = "Sending...";
  try {
    const res = await fetch("/api/admin/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "retry-email", referenceId }),
    });
    if (res.ok) {
      await loadSubmissions();
    }
  } finally {
    btn.disabled = false;
  }
}

async function loadSubmissions() {
  const res = await fetch("/api/admin/submissions", { cache: "no-store" });
  if (res.status === 401) {
    showLogin();
    return;
  }
  const data = await res.json();
  allSubmissions = data.submissions || [];
  renderStats(data.stats || {});
  renderTable();
  showDashboard();
}

async function init() {
  const authRes = await fetch("/api/admin/auth", { cache: "no-store" });
  const authData = await authRes.json().catch(() => ({}));
  if (authData.authenticated) {
    await loadSubmissions();
  } else {
    showLogin();
  }

  document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.classList.add("hidden");
    const password = document.getElementById("admin-password").value;
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      loginError.textContent = data.error || "Authentication failed.";
      loginError.classList.remove("hidden");
      return;
    }
    document.getElementById("admin-password").value = "";
    await loadSubmissions();
  });

  logoutBtn.addEventListener("click", async () => {
    await fetch("/api/admin/auth", { method: "DELETE" });
    allSubmissions = [];
    showLogin();
  });

  document.getElementById("btn-refresh").addEventListener("click", loadSubmissions);
  document.getElementById("btn-export-csv").addEventListener("click", () => {
    window.location.href = "/api/admin/submissions?format=csv";
  });
  document.getElementById("search-input").addEventListener("input", renderTable);
  document.getElementById("sort-select").addEventListener("change", renderTable);
  document.getElementById("btn-close-dialog").addEventListener("click", () => dialog.close());
}

init();
