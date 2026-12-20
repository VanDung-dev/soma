import type { LessonQuestion, LessonText } from "../shared/contract";

export type Quiz = { id: string; title: LessonText; questions: LessonQuestion[] };

const prefix = "soma.quiz-v1:";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isText(value: unknown): value is LessonText {
  return isRecord(value) && typeof value.vi === "string" && typeof value.en === "string"
    && (value.html === undefined || (Array.isArray(value.html) && value.html.every(lang => lang === "vi" || lang === "en")));
}

function isQuestion(value: unknown): value is LessonQuestion {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id || !isText(value.prompt)
    || !isText(value.explanation) || !Array.isArray(value.choices)) return false;
  const choiceIds = new Set<string>();
  for (const choice of value.choices) {
    if (!isRecord(choice) || typeof choice.id !== "string" || !choice.id || choiceIds.has(choice.id) || !isText(choice.text)) return false;
    choiceIds.add(choice.id);
  }
  if (value.answerIds === undefined) return typeof value.answerId === "string" && (!value.answerId || choiceIds.has(value.answerId));
  return value.answerId === undefined && Array.isArray(value.answerIds)
    && value.answerIds.length > 0 && new Set(value.answerIds).size === value.answerIds.length
    && value.answerIds.every(id => typeof id === "string" && choiceIds.has(id));
}

function readQuiz(raw: string, id: string): Quiz {
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || value.id !== id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
    || !isText(value.title) || !Array.isArray(value.questions) || !value.questions.every(isQuestion)
    || new Set(value.questions.map(question => question.id)).size !== value.questions.length) {
    throw new Error("Invalid quiz draft");
  }
  return { id, title: value.title, questions: value.questions };
}

export function listLegacyQuizzes() {
  const quizzes: Quiz[] = [];
  let unreadable = 0;
  for (const key of Object.keys(localStorage).filter(key => key.startsWith(prefix))) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    try { quizzes.push(readQuiz(raw, key.slice(prefix.length))); }
    catch { unreadable++; }
  }
  return { quizzes, unreadable };
}
