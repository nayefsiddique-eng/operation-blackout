const STORAGE_KEY = "ob_assessment_state_v1";
const TEAM_LOCK_KEY = "ob_team_registered_v1";
const OPTION_LETTERS = ["A", "B", "C", "D"];

const state = {
  view: "landing",
  questions: [],
  totalQuestions: 15,
  currentIndex: 0,
  registeredTeam: null,
  participant: {
    fullName: "",
    rollNumber: "",
    branch: "",
    year: "",
  },
  answers: Array(15).fill(null),
  idempotencyKey: generateIdempotencyKey(),
  teamIdempotencyKey: generateIdempotencyKey(),
  submitting: false,
  registeringTeam: false,
};

function generateIdempotencyKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `ob-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const views = {
  landing: document.getElementById("view-landing"),
  register: document.getElementById("view-register"),
  teamSuccess: document.getElementById("view-team-success"),
  quiz: document.getElementById("view-quiz"),
  review: document.getElementById("view-review"),
  success: document.getElementById("view-success"),
  error: document.getElementById("view-error"),
};

function showView(name) {
  state.view = name;
  Object.entries(views).forEach(([key, el]) => {
    if (!el) return;
    if (key === name) {
      el.classList.remove("hidden");
    } else {
      el.classList.add("hidden");
    }
  });
  saveState();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function saveState() {
  if (state.view === "success") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        view: state.view === "error" ? "review" : state.view,
        currentIndex: state.currentIndex,
        participant: state.participant,
        answers: state.answers,
        idempotencyKey: state.idempotencyKey,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedState() {
  try {
    const teamRaw = localStorage.getItem(TEAM_LOCK_KEY);
    if (teamRaw) {
      const parsedTeam = JSON.parse(teamRaw);
      if (parsedTeam?.registrationId && Array.isArray(parsedTeam.members) && parsedTeam.members.length === 3) {
        state.registeredTeam = parsedTeam;
        state.participant = {
          fullName: `${parsedTeam.teamName} - ${parsedTeam.members[0].fullName}`,
          rollNumber: parsedTeam.members[0].rollNumber,
          branch: parsedTeam.members[0].branch,
          year: parsedTeam.members[0].year,
        };
      }
    }

    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.participant && saved.participant.fullName) {
      state.participant = { ...state.participant, ...saved.participant };
    }
    if (Array.isArray(saved.answers) && saved.answers.length === 15) {
      state.answers = saved.answers.map((v) =>
        Number.isInteger(v) && v >= 0 && v <= 3 ? v : null
      );
    }
    if (Number.isInteger(saved.currentIndex) && saved.currentIndex >= 0 && saved.currentIndex < 15) {
      state.currentIndex = saved.currentIndex;
    }
    if (typeof saved.idempotencyKey === "string" && saved.idempotencyKey.length >= 8) {
      state.idempotencyKey = saved.idempotencyKey;
    }
    if (saved.view && ["landing", "register", "teamSuccess", "quiz", "review"].includes(saved.view)) {
      state.view = saved.view;
    }
  } catch {
    // Ignore corrupted storage
  }
}

function clearSavedQuizState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

async function fetchQuestions() {
  const res = await fetch("/api/questions", { cache: "no-store" });
  if (!res.ok) throw new Error("Unable to load investigation case files.");
  const data = await res.json();
  state.questions = data.questions || [];
  state.totalQuestions = data.totalQuestions || state.questions.length;
}

function openTeamRegistrationView() {
  if (state.registeredTeam) {
    renderTeamSuccess(state.registeredTeam);
    showView("teamSuccess");
    return;
  }
  showView("register");
}

function renderTeamSuccess(team) {
  document.getElementById(
    "team-success-reg-id"
  ).textContent = `REGISTRATION ID: ${team.registrationId}`;
  const summary = document.getElementById("team-success-summary");
  summary.innerHTML = "";

  const label = document.createElement("p");
  label.className = "briefing-label";
  label.textContent = `TEAM: ${team.teamName} // STATUS: REGISTERED`;
  summary.appendChild(label);

  (team.members || []).forEach((m, idx) => {
    const p = document.createElement("p");
    p.className = "briefing-copy";
    p.style.marginBottom = "6px";
    p.textContent = `Member ${idx + 1}: ${m.fullName} (${m.rollNumber}) — ${m.branch}, ${m.year}`;
    summary.appendChild(p);
  });
}

async function checkTeamAvailability() {
  const input = document.getElementById("reg-team-name");
  const statusEl = document.getElementById("team-availability-status");
  const errEl = document.getElementById("err-team-name");
  const teamName = input.value.trim();

  errEl.textContent = "";
  statusEl.className = "field-status";

  if (teamName.length < 2) {
    statusEl.textContent = "";
    return;
  }

  statusEl.textContent = "Checking availability...";
  try {
    const res = await fetch(
      `/api/team-availability?teamName=${encodeURIComponent(teamName)}`,
      { cache: "no-store" }
    );
    const data = await res.json();
    if (data.available) {
      statusEl.textContent = "Team name is available.";
      statusEl.classList.add("available");
    } else {
      statusEl.textContent =
        data.message ||
        "This team name has already been registered. Duplicate team names are not permitted.";
      statusEl.classList.add("unavailable");
    }
  } catch {
    statusEl.textContent = "";
  }
}

function readTeamForm() {
  const teamName = document.getElementById("reg-team-name").value.trim();
  const members = [1, 2, 3].map((n) => ({
    fullName: document.getElementById(`m${n}-name`).value.trim(),
    rollNumber: document.getElementById(`m${n}-roll`).value.trim(),
    branch: document.getElementById(`m${n}-branch`).value.trim(),
    year: document.getElementById(`m${n}-year`).value.trim(),
  }));
  return { teamName, members };
}

function validateTeamClient({ teamName, members }) {
  const errBox = document.getElementById("team-reg-error");
  const errTeamName = document.getElementById("err-team-name");
  errBox.classList.add("hidden");
  errBox.textContent = "";
  errTeamName.textContent = "";

  if (teamName.length < 2) {
    errTeamName.textContent = "Please enter a valid unique Team Name (at least 2 characters).";
    return false;
  }

  for (let i = 0; i < 3; i += 1) {
    const m = members[i];
    if (!m.fullName || !m.rollNumber || !m.branch || !m.year) {
      errBox.textContent = "Please provide the details of all three team members.";
      errBox.classList.remove("hidden");
      return false;
    }
    if (m.fullName.length < 2 || m.rollNumber.length < 2 || m.branch.length < 2) {
      errBox.textContent = "Please provide the details of all three team members.";
      errBox.classList.remove("hidden");
      return false;
    }
  }

  const rolls = members.map((m) => m.rollNumber.toUpperCase().replace(/\s+/g, ""));
  if (new Set(rolls).size !== 3) {
    errBox.textContent =
      "Duplicate participant within the same team. All three members must be distinct.";
    errBox.classList.remove("hidden");
    return false;
  }

  return true;
}

async function handleTeamSubmit(e) {
  e.preventDefault();
  if (state.registeringTeam || state.registeredTeam) return;

  const payload = readTeamForm();
  if (!validateTeamClient(payload)) return;

  const submitBtn = document.getElementById("btn-register-team");
  const errBox = document.getElementById("team-reg-error");
  state.registeringTeam = true;
  submitBtn.disabled = true;
  submitBtn.textContent = "REGISTERING TEAM...";

  try {
    const res = await fetch("/api/register-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        idempotencyKey: state.teamIdempotencyKey,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      errBox.textContent =
        data.error || "Team registration failed. Please check your details and try again.";
      errBox.classList.remove("hidden");
      return;
    }

    const registeredTeam = {
      registrationId: data.registrationId,
      teamName: data.teamName,
      registeredAt: data.registeredAt,
      members: payload.members,
    };
    state.registeredTeam = registeredTeam;
    state.participant = {
      fullName: `${registeredTeam.teamName} - ${payload.members[0].fullName}`,
      rollNumber: payload.members[0].rollNumber,
      branch: payload.members[0].branch,
      year: payload.members[0].year,
    };

    try {
      localStorage.setItem(TEAM_LOCK_KEY, JSON.stringify(registeredTeam));
    } catch {
      // Ignore
    }

    renderTeamSuccess(registeredTeam);
    showView("teamSuccess");
  } catch {
    errBox.textContent = "Network error while registering team. Please try again.";
    errBox.classList.remove("hidden");
  } finally {
    state.registeringTeam = false;
    submitBtn.disabled = false;
    submitBtn.textContent = "SUBMIT TEAM REGISTRATION";
  }
}

function renderQuiz() {
  if (!state.questions.length) return;
  const q = state.questions[state.currentIndex];
  const answeredCount = state.answers.filter((a) => a !== null).length;
  const remainingCount = state.totalQuestions - answeredCount;
  const currentAnswer = state.answers[state.currentIndex];

  document.getElementById("quiz-q-label").textContent = `CASE FILE // QUESTION ${String(
    state.currentIndex + 1
  ).padStart(2, "0")}`;

  const badge = document.getElementById("evidence-badge");
  if (currentAnswer !== null) {
    badge.textContent = "EVIDENCE RECORDED";
    badge.classList.add("recorded");
  } else {
    badge.textContent = "AWAITING FINDING";
    badge.classList.remove("recorded");
  }

  const pct = Math.round((answeredCount / state.totalQuestions) * 100);
  document.getElementById("progress-fill").style.width = `${pct}%`;
  const progressTrack = document.querySelector(".progress-track");
  progressTrack.setAttribute("aria-valuenow", String(answeredCount));

  document.getElementById(
    "progress-text"
  ).textContent = `INVESTIGATION PROGRESS: ${answeredCount} / ${state.totalQuestions} ANSWERED`;
  document.getElementById("remaining-text").textContent = `${remainingCount} REMAINING`;
  document.getElementById("question-text").textContent = q.question;

  const fieldset = document.getElementById("options-fieldset");
  fieldset.innerHTML = "";
  const legend = document.createElement("legend");
  legend.className = "sr-only";
  legend.textContent = `Question ${state.currentIndex + 1} options`;
  fieldset.appendChild(legend);

  q.options.forEach((optText, optIndex) => {
    const label = document.createElement("label");
    label.className = `option-card${currentAnswer === optIndex ? " selected" : ""}`;

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = `question-${q.id}`;
    radio.value = String(optIndex);
    radio.className = "option-radio";
    radio.checked = currentAnswer === optIndex;

    radio.addEventListener("change", () => {
      state.answers[state.currentIndex] = optIndex;
      saveState();
      renderQuiz();
    });

    const keySpan = document.createElement("span");
    keySpan.className = "option-key";
    keySpan.textContent = OPTION_LETTERS[optIndex];

    const textSpan = document.createElement("span");
    textSpan.className = "option-text";
    textSpan.textContent = optText;

    label.append(radio, keySpan, textSpan);
    fieldset.appendChild(label);
  });

  const prevBtn = document.getElementById("btn-prev-q");
  const nextBtn = document.getElementById("btn-next-q");
  prevBtn.disabled = state.currentIndex === 0;
  nextBtn.textContent =
    state.currentIndex === state.totalQuestions - 1 ? "Review Findings" : "Next";

  const grid = document.getElementById("question-grid");
  grid.innerHTML = "";
  for (let i = 0; i < state.totalQuestions; i += 1) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "q-tile";
    if (state.answers[i] !== null) tile.classList.add("answered");
    if (i === state.currentIndex) tile.classList.add("current");
    tile.textContent = String(i + 1).padStart(2, "0");
    tile.setAttribute("aria-label", `Go to question ${i + 1}`);
    tile.addEventListener("click", () => {
      state.currentIndex = i;
      saveState();
      renderQuiz();
    });
    grid.appendChild(tile);
  }
}

function renderReview() {
  const answeredCount = state.answers.filter((a) => a !== null).length;
  const allAnswered = answeredCount === state.totalQuestions;

  document.getElementById(
    "review-summary"
  ).textContent = `Team/Investigator: ${state.participant.fullName} (${state.participant.rollNumber}) — ${answeredCount} of ${state.totalQuestions} case files answered.`;

  const warningEl = document.getElementById("review-warning");
  if (!allAnswered) {
    const missing = state.answers
      .map((a, idx) => (a === null ? idx + 1 : null))
      .filter(Boolean);
    warningEl.textContent = `Incomplete Investigation: Question(s) ${missing.join(
      ", "
    )} still require a finding before submission.`;
    warningEl.classList.remove("hidden");
  } else {
    warningEl.classList.add("hidden");
  }

  const list = document.getElementById("review-list");
  list.innerHTML = "";
  state.questions.forEach((q, idx) => {
    const sel = state.answers[idx];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `review-item${sel === null ? " unanswered" : ""}`;
    btn.addEventListener("click", () => {
      state.currentIndex = idx;
      renderQuiz();
      showView("quiz");
    });

    const left = document.createElement("div");
    const qDiv = document.createElement("div");
    qDiv.className = "review-q";
    qDiv.textContent = `${String(idx + 1).padStart(2, "0")}. ${q.question}`;

    const aDiv = document.createElement("div");
    aDiv.className = "review-a";
    aDiv.textContent =
      sel !== null
        ? `Selected: ${OPTION_LETTERS[sel]}) ${q.options[sel]}`
        : "UNANSWERED — Click to select finding";

    left.append(qDiv, aDiv);

    const editTag = document.createElement("span");
    editTag.className = "evidence-badge";
    editTag.textContent = sel !== null ? "EDIT" : "MISSING";

    btn.append(left, editTag);
    list.appendChild(btn);
  });

  const confirmBox = document.getElementById("confirm-final-checkbox");
  const submitBtn = document.getElementById("btn-submit-final");
  submitBtn.disabled = !(allAnswered && confirmBox.checked) || state.submitting;
}

async function submitAssessment() {
  const answeredCount = state.answers.filter((a) => a !== null).length;
  if (answeredCount !== state.totalQuestions || state.submitting) return;

  state.submitting = true;
  const submitBtn = document.getElementById("btn-submit-final");
  const retryBtn = document.getElementById("btn-error-retry");
  submitBtn.disabled = true;
  submitBtn.textContent = "TRANSMITTING DOSSIER...";
  retryBtn.disabled = true;
  retryBtn.textContent = "RETRYING...";

  try {
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: state.participant.fullName,
        rollNumber: state.participant.rollNumber,
        branch: state.participant.branch,
        year: state.participant.year,
        answers: state.answers,
        idempotencyKey: state.idempotencyKey,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(
        data.error || `Server returned status ${res.status}. Please try again.`
      );
    }

    clearSavedQuizState();
    document.getElementById(
      "success-ref-id"
    ).textContent = `REFERENCE ID: ${data.referenceId}`;
    document.getElementById(
      "success-meta"
    ).textContent = `Team/Investigator: ${state.participant.fullName} (${state.participant.rollNumber}) | Recorded at ${new Date(
      data.submittedAt
    ).toLocaleString()}`;
    showView("success");
  } catch (err) {
    document.getElementById("error-message").textContent =
      err?.message || "Network error while transmitting your investigation.";
    showView("error");
  } finally {
    state.submitting = false;
    submitBtn.textContent = "SUBMIT INVESTIGATION";
    retryBtn.disabled = false;
    retryBtn.textContent = "RETRY SUBMISSION";
  }
}

async function init() {
  loadSavedState();

  try {
    await fetchQuestions();
  } catch (err) {
    document.getElementById("error-message").textContent =
      err?.message || "Failed to load questions. Please refresh the page.";
    showView("error");
    return;
  }

  document
    .getElementById("btn-open-team-reg")
    .addEventListener("click", openTeamRegistrationView);

  document
    .getElementById("btn-start-investigation")
    .addEventListener("click", () => {
      if (!state.registeredTeam) {
        openTeamRegistrationView();
      } else {
        renderQuiz();
        showView("quiz");
      }
    });

  document
    .getElementById("btn-back-landing")
    .addEventListener("click", () => showView("landing"));

  document
    .getElementById("btn-check-team")
    .addEventListener("click", checkTeamAvailability);

  document
    .getElementById("reg-team-name")
    .addEventListener("blur", checkTeamAvailability);

  document
    .getElementById("registration-form")
    .addEventListener("submit", handleTeamSubmit);

  document
    .getElementById("btn-team-home")
    .addEventListener("click", () => showView("landing"));

  document
    .getElementById("btn-team-to-quiz")
    .addEventListener("click", () => {
      renderQuiz();
      showView("quiz");
    });

  document.getElementById("btn-prev-q").addEventListener("click", () => {
    if (state.currentIndex > 0) {
      state.currentIndex -= 1;
      saveState();
      renderQuiz();
    }
  });

  document.getElementById("btn-next-q").addEventListener("click", () => {
    if (state.currentIndex < state.totalQuestions - 1) {
      state.currentIndex += 1;
      saveState();
      renderQuiz();
    } else {
      renderReview();
      showView("review");
    }
  });

  document.getElementById("btn-open-review").addEventListener("click", () => {
    renderReview();
    showView("review");
  });

  document.getElementById("btn-back-quiz").addEventListener("click", () => {
    renderQuiz();
    showView("quiz");
  });

  document
    .getElementById("confirm-final-checkbox")
    .addEventListener("change", () => {
      const answeredCount = state.answers.filter((a) => a !== null).length;
      const checked = document.getElementById("confirm-final-checkbox").checked;
      document.getElementById("btn-submit-final").disabled = !(
        answeredCount === state.totalQuestions && checked
      );
    });

  document
    .getElementById("btn-submit-final")
    .addEventListener("click", submitAssessment);

  document
    .getElementById("btn-error-retry")
    .addEventListener("click", submitAssessment);

  document.getElementById("btn-error-review").addEventListener("click", () => {
    renderReview();
    showView("review");
  });

  if (state.view === "quiz" && state.registeredTeam) {
    renderQuiz();
    showView("quiz");
  } else if (state.view === "review" && state.registeredTeam) {
    renderReview();
    showView("review");
  } else if (state.view === "teamSuccess" && state.registeredTeam) {
    renderTeamSuccess(state.registeredTeam);
    showView("teamSuccess");
  } else if (state.view === "register") {
    openTeamRegistrationView();
  } else {
    showView("landing");
  }
}

init();
