const STORAGE_KEY = "ob_assessment_state_v1";
const OPTION_LETTERS = ["A", "B", "C", "D"];

const state = {
  view: "landing",
  questions: [],
  totalQuestions: 15,
  currentIndex: 0,
  participant: {
    fullName: "",
    rollNumber: "",
    branch: "",
    year: "",
  },
  answers: Array(15).fill(null),
  idempotencyKey: generateIdempotencyKey(),
  submitting: false,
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
  quiz: document.getElementById("view-quiz"),
  review: document.getElementById("view-review"),
  success: document.getElementById("view-success"),
  error: document.getElementById("view-error"),
};

function showView(name) {
  state.view = name;
  Object.entries(views).forEach(([key, el]) => {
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
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.participant) state.participant = { ...state.participant, ...saved.participant };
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
    if (saved.view && ["landing", "register", "quiz", "review"].includes(saved.view)) {
      state.view = saved.view;
    }
  } catch {
    // Ignore corrupted storage
  }
}

function clearSavedState() {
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

function populateRegistrationForm() {
  document.getElementById("reg-name").value = state.participant.fullName || "";
  document.getElementById("reg-roll").value = state.participant.rollNumber || "";
  document.getElementById("reg-branch").value = state.participant.branch || "";
  document.getElementById("reg-year").value = state.participant.year || "";
}

function validateRegistration() {
  const fullName = document.getElementById("reg-name").value.trim();
  const rollNumber = document.getElementById("reg-roll").value.trim();
  const branch = document.getElementById("reg-branch").value.trim();
  const year = document.getElementById("reg-year").value.trim();

  const errors = {
    name: "",
    roll: "",
    branch: "",
    year: "",
  };

  if (fullName.length < 2) {
    errors.name = "Please enter your full name (at least 2 characters).";
  } else if (!/^[a-zA-Z0-9 .,'-]{2,100}$/.test(fullName)) {
    errors.name = "Name contains unsupported characters.";
  }

  if (rollNumber.length < 2 || !/^[a-zA-Z0-9/_-]{2,40}$/.test(rollNumber)) {
    errors.roll = "Enter a valid roll number (letters, numbers, hyphens, or slashes).";
  }

  if (branch.length < 2) {
    errors.branch = "Please enter your branch or department.";
  }

  if (!year) {
    errors.year = "Please select your year of study.";
  }

  document.getElementById("err-name").textContent = errors.name;
  document.getElementById("err-roll").textContent = errors.roll;
  document.getElementById("err-branch").textContent = errors.branch;
  document.getElementById("err-year").textContent = errors.year;

  const hasError = Object.values(errors).some(Boolean);
  if (hasError) return false;

  state.participant = { fullName, rollNumber, branch, year };
  return true;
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

  // Render 15-tile question map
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
  ).textContent = `Investigator: ${state.participant.fullName} (${state.participant.rollNumber}) — ${answeredCount} of ${state.totalQuestions} case files answered.`;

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

    clearSavedState();
    document.getElementById(
      "success-ref-id"
    ).textContent = `REFERENCE ID: ${data.referenceId}`;
    document.getElementById(
      "success-meta"
    ).textContent = `Investigator: ${state.participant.fullName} (${state.participant.rollNumber}) | Recorded at ${new Date(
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
  populateRegistrationForm();

  try {
    await fetchQuestions();
  } catch (err) {
    document.getElementById("error-message").textContent =
      err?.message || "Failed to load questions. Please refresh the page.";
    showView("error");
    return;
  }

  document
    .getElementById("btn-start-investigation")
    .addEventListener("click", () => showView("register"));

  document
    .getElementById("btn-back-landing")
    .addEventListener("click", () => showView("landing"));

  document
    .getElementById("registration-form")
    .addEventListener("submit", (e) => {
      e.preventDefault();
      if (validateRegistration()) {
        renderQuiz();
        showView("quiz");
      }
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

  // Restore saved view if participant refreshed mid-quiz
  if (state.view === "quiz" && state.participant.fullName) {
    renderQuiz();
    showView("quiz");
  } else if (state.view === "review" && state.participant.fullName) {
    renderReview();
    showView("review");
  } else if (state.view === "register") {
    showView("register");
  } else {
    showView("landing");
  }
}

init();
