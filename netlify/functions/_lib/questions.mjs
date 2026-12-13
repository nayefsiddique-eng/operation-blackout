/**
 * Server-side Operation Blackout question bank and private answer key.
 * NEVER import or expose ANSWER_KEY or correctIndex in public/ frontend files.
 */

const QUESTIONS_WITH_KEY = Object.freeze([
  {
    id: 1,
    question: "CIA stands for?",
    options: [
      "Confidentiality Integrity Availability",
      "Control Internet Access",
      "Code Input Analysis",
      "Cyber Internal Audit",
    ],
    correctIndex: 0,
  },
  {
    id: 2,
    question: "Base64 is?",
    options: ["Encryption", "Encoding", "Firewall", "Antivirus"],
    correctIndex: 1,
  },
  {
    id: 3,
    question: "Which tool reads PCAPs?",
    options: ["Paint", "Excel", "Wireshark", "Notepad"],
    correctIndex: 2,
  },
  {
    id: 4,
    question: "What does MFA add?",
    options: [
      "More storage",
      "More bandwidth",
      "More usernames",
      "Another authentication factor",
    ],
    correctIndex: 3,
  },
  {
    id: 5,
    question: "Suspicious email: first action?",
    options: [
      "Report it",
      "Click link",
      "Reply password",
      "Forward to everyone",
    ],
    correctIndex: 0,
  },
  {
    id: 6,
    question: "Which command lists files?",
    options: ["cat", "ls", "pwd", "cd"],
    correctIndex: 1,
  },
  {
    id: 7,
    question: "Which is a strong password practice?",
    options: [
      "Reuse passwords",
      "Use names",
      "Use unique long passwords",
      "Share passwords",
    ],
    correctIndex: 2,
  },
  {
    id: 8,
    question: "What is a CTF flag?",
    options: ["Router", "Virus", "Browser", "Challenge answer token"],
    correctIndex: 3,
  },
  {
    id: 9,
    question: "What does metadata describe?",
    options: [
      "Information about a file",
      "Only passwords",
      "Only IP addresses",
      "Only malware",
    ],
    correctIndex: 0,
  },
  {
    id: 10,
    question: "Can you scan any campus network?",
    options: [
      "Yes",
      "Only with explicit permission",
      "Only at night",
      "Only with Linux",
    ],
    correctIndex: 1,
  },
  {
    id: 11,
    question: "HTTPS default port?",
    options: ["21", "22", "443", "25"],
    correctIndex: 2,
  },
  {
    id: 12,
    question: "What does a hash help check?",
    options: ["Screen size", "Battery", "Internet speed", "File integrity"],
    correctIndex: 3,
  },
  {
    id: 13,
    question: "An IP alone proves a person\u2019s identity?",
    options: ["No", "Yes", "Always on Wi-Fi", "Always on LAN"],
    correctIndex: 0,
  },
  {
    id: 14,
    question: "A phishing email often creates?",
    options: ["Backups", "Urgency", "Encryption", "Updates"],
    correctIndex: 1,
  },
  {
    id: 15,
    question: "Which action preserves evidence?",
    options: [
      "Delete logs",
      "Edit timestamps",
      "Keep original copies",
      "Overwrite files",
    ],
    correctIndex: 2,
  },
]);

export const TOTAL_QUESTIONS = QUESTIONS_WITH_KEY.length;

/**
 * Sanitized questions safe for public client consumption (no correctIndex).
 */
export const PUBLIC_QUESTIONS = Object.freeze(
  QUESTIONS_WITH_KEY.map(({ id, question, options }) => ({
    id,
    question,
    options: [...options],
  }))
);

/**
 * Evaluates an array of 15 integer selections (0..3) strictly server-side.
 * @param {number[]} answers
 */
export function evaluateAnswers(answers) {
  let correctCount = 0;
  const breakdown = QUESTIONS_WITH_KEY.map((q, index) => {
    const raw = answers[index];
    const selectedIndex =
      Number.isInteger(raw) && raw >= 0 && raw <= 3 ? raw : null;
    const isCorrect = selectedIndex !== null && selectedIndex === q.correctIndex;
    if (isCorrect) correctCount += 1;
    return {
      questionNumber: q.id,
      questionText: q.question,
      selectedIndex,
      selectedAnswer:
        selectedIndex !== null ? q.options[selectedIndex] : "(UNANSWERED)",
      correctIndex: q.correctIndex,
      correctAnswer: q.options[q.correctIndex],
      status:
        selectedIndex === null
          ? "Unanswered"
          : isCorrect
          ? "Correct"
          : "Incorrect",
      isCorrect,
    };
  });

  const incorrectCount = TOTAL_QUESTIONS - correctCount;
  const percentage = Number(((correctCount / TOTAL_QUESTIONS) * 100).toFixed(2));

  return {
    totalQuestions: TOTAL_QUESTIONS,
    correctCount,
    incorrectCount,
    score: correctCount,
    percentage,
    breakdown,
  };
}
