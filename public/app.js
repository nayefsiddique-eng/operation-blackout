const STORAGE_KEY = "ob_assessment_state_v1";
const TEAM_LOCK_KEY = "ob_team_registered_v1";
const OPTION_LETTERS = ["A", "B", "C", "D"];
let availabilitySeq = 0;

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
  resume: document.getElementById("view-resume"),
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
    localStorage.removeItem(TEAM_LOCK_KEY);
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
  const codeEl = document.getElementById("team-success-access-code");
  if (codeEl) {
    codeEl.textContent = team.accessCode
      ? `TEAM ACCESS CODE: ${team.accessCode}`
      : "TEAM ACCESS CODE: SAVED AT REGISTRATION";
  }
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

function resetAvailabilityStatus() {
  availabilitySeq += 1;
  const statusEl = document.getElementById("team-availability-status");
  if (statusEl) {
    statusEl.textContent = "";
    statusEl.className = "field-status";
  }
}

async function checkTeamAvailability() {
  const input = document.getElementById("reg-team-name");
  const statusEl = document.getElementById("team-availability-status");
  const errEl = document.getElementById("err-team-name");
  const teamName = input.value.trim();
  const rollNumbers = [1, 2, 3]
    .map((n) => document.getElementById(`m${n}-roll`)?.value.trim() || "")
    .filter((r) => r.length >= 2);

  errEl.textContent = "";
  statusEl.className = "field-status";

  if (teamName.length < 2 && rollNumbers.length === 0) {
    statusEl.textContent = "";
    return null;
  }

  const reqId = ++availabilitySeq;
  statusEl.textContent = "Checking availability...";
  try {
    const params = new URLSearchParams();
    if (teamName.length >= 2) params.set("teamName", teamName);
    if (rollNumbers.length > 0) params.set("rollNumbers", rollNumbers.join(","));
    params.set("_t", String(Date.now()));

    const res = await fetch(`/api/team-availability?${params.toString()}`, {
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (reqId !== availabilitySeq) return null;

    if (!res.ok || !data || typeof data.available !== "boolean") {
      statusEl.textContent =
        data?.error || "Unable to verify availability. Please try again.";
      statusEl.classList.add("unavailable");
      return { available: false, message: statusEl.textContent };
    }

    if (data.available) {
      statusEl.textContent = data.message || "Team name is available.";
      statusEl.classList.add("available");
    } else {
      statusEl.textContent =
        data.message || "This team is already registered.";
      statusEl.classList.add("unavailable");
    }
    return data;
  } catch {
    if (reqId === availabilitySeq) {
      statusEl.textContent = "Unable to verify availability. Please try again.";
      statusEl.classList.add("unavailable");
    }
    return null;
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

  if (!members[0]?.fullName || members[0].fullName.length < 2) {
    errBox.textContent = "Please enter the Team Leader's full name (at least 2 characters).";
    errBox.classList.remove("hidden");
    return false;
  }

  for (let i = 0; i < 3; i += 1) {
    const m = members[i];
    if (!m.rollNumber || m.rollNumber.length < 2) {
      errBox.textContent = "Please provide the roll numbers of all three team members.";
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
    const avail = await checkTeamAvailability();
    if (avail && avail.available === false) {
      errBox.textContent =
        avail.message || "This team is already registered.";
      errBox.classList.remove("hidden");
      return;
    }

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
      accessCode: data.accessCode || "",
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

async function handleTeamResume(e) {
  e.preventDefault();
  const regId = (document.getElementById("resume-reg-id")?.value || "").trim().toUpperCase();
  const accessCode = (document.getElementById("resume-access-code")?.value || "").trim().toUpperCase();
  const errBox = document.getElementById("resume-error");
  const btn = document.getElementById("btn-resume-submit");
  errBox.classList.add("hidden");
  errBox.textContent = "";

  if (!regId || !accessCode) {
    errBox.textContent = "Please enter both your Registration ID and Team Access Code.";
    errBox.classList.remove("hidden");
    return;
  }

  btn.disabled = true;
  btn.textContent = "VERIFYING...";
  try {
    const res = await fetch("/api/team-resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ registrationId: regId, accessCode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.team) {
      errBox.textContent = data.error || "Invalid Registration ID or Team Access Code.";
      errBox.classList.remove("hidden");
      return;
    }

    const m0 = data.team.members?.[0] || {};
    state.registeredTeam = { ...data.team, accessCode };
    state.participant = {
      fullName: `${data.team.teamName} - ${m0.fullName || ""}`,
      rollNumber: m0.rollNumber || "",
      branch: m0.branch || "",
      year: m0.year || "",
    };
    state.answers = Array(state.totalQuestions || 15).fill(null);
    state.currentIndex = 0;
    renderQuiz();
    showView("quiz");
  } catch {
    errBox.textContent = "Network error while verifying team credentials. Please try again.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "VERIFY & RESUME";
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
  const confirmTextEl = document.getElementById("confirm-final-text");
  if (!allAnswered) {
    warningEl.textContent = `You have answered ${answeredCount} out of ${state.totalQuestions} questions. Unanswered questions will receive zero points.`;
    warningEl.classList.remove("hidden");
    if (confirmTextEl) {
      confirmTextEl.textContent = `You have answered ${answeredCount} out of ${state.totalQuestions} questions. Unanswered questions will receive zero points. I confirm I want to submit.`;
    }
  } else {
    warningEl.classList.add("hidden");
    if (confirmTextEl) {
      confirmTextEl.textContent = `I confirm that all ${state.totalQuestions} findings above are final and ready for official evaluation by the Operation Blackout investigation team.`;
    }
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
  submitBtn.disabled = !confirmBox.checked || state.submitting;
}

async function submitAssessment() {
  if (state.submitting) return;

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
        registrationId: state.registeredTeam?.registrationId || "",
        accessCode: state.registeredTeam?.accessCode || "",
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

    const submittedTeamLabel = `${state.participant.fullName} (${state.participant.rollNumber})`;
    state.registeredTeam = null;
    state.answers = Array(state.totalQuestions || 15).fill(null);
    state.currentIndex = 0;
    clearSavedQuizState();
    document.getElementById(
      "success-ref-id"
    ).textContent = `REFERENCE ID: ${data.referenceId}`;
    document.getElementById(
      "success-meta"
    ).textContent = `Team/Investigator: ${submittedTeamLabel} | Recorded at ${new Date(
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
  clearSavedQuizState();
  state.registeredTeam = null;
  state.view = "landing";
  state.currentIndex = 0;
  state.answers = Array(15).fill(null);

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

  const openResumeBtn = document.getElementById("btn-open-resume");
  if (openResumeBtn) {
    openResumeBtn.addEventListener("click", () => {
      const errBox = document.getElementById("resume-error");
      if (errBox) {
        errBox.classList.add("hidden");
        errBox.textContent = "";
      }
      showView("resume");
    });
  }
  const resumeHomeBtn = document.getElementById("btn-resume-home");
  if (resumeHomeBtn) {
    resumeHomeBtn.addEventListener("click", () => showView("landing"));
  }
  const resumeForm = document.getElementById("resume-form");
  if (resumeForm) {
    resumeForm.addEventListener("submit", handleTeamResume);
  }

  document
    .getElementById("btn-back-landing")
    .addEventListener("click", () => showView("landing"));

  document
    .getElementById("btn-check-team")
    .addEventListener("click", checkTeamAvailability);

  document
    .getElementById("reg-team-name")
    .addEventListener("input", resetAvailabilityStatus);
  document
    .getElementById("reg-team-name")
    .addEventListener("blur", checkTeamAvailability);

  [1, 2, 3].forEach((n) => {
    const rollInput = document.getElementById(`m${n}-roll`);
    if (rollInput) {
      rollInput.addEventListener("input", resetAvailabilityStatus);
      rollInput.addEventListener("blur", checkTeamAvailability);
    }
  });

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
      const checked = document.getElementById("confirm-final-checkbox").checked;
      document.getElementById("btn-submit-final").disabled = !checked || state.submitting;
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

  showView("landing");
}

init();
