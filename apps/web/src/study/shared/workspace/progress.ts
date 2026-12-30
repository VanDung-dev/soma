import { useMemo, useRef, useState } from "react";
import { initialize_lesson_progress, lesson_playback, update_lesson_progress } from "../../../content/content.js";
import type { LessonQuestionDisplay, LessonStep } from "../contract";

export type StudyProgressAction =
  | { kind: "jump"; stepId?: string }
  | { kind: "advance"; stepId: string; nextStepId?: string }
  | { kind: "check_answers"; stepId: string; answers: { questionId: string; answerIds: readonly string[]; choiceIds: readonly string[] }[] };

export type StudyPlayback = {
  index: number;
  complete: boolean;
  read: boolean;
  nextLocked: boolean;
  awaitingAnswers: boolean;
  questionsOnly: boolean;
  showQuestions: boolean;
  correctQuestions: string[];
  rows: { read: boolean; locked: boolean }[];
};

const PROGRESS_STORAGE_PREFIX = "soma.lesson-progress-v1:";

type ProgressSection = Pick<LessonStep, "id" | "mode" | "questionRef"> & { questions: readonly LessonQuestionDisplay[] };

function storedProgress(key: string) {
  try { return localStorage.getItem(key) ?? "null"; }
  catch { return "null"; }
}

export function removeLessonProgress(lessonId: string) {
  localStorage.removeItem(PROGRESS_STORAGE_PREFIX + lessonId);
}

export function useLessonProgress(lessonId: string, sections: readonly ProgressSection[], issues: ReadonlyMap<string, unknown>) {
  const key = PROGRESS_STORAGE_PREFIX + lessonId;
  const rules = useMemo(() => sections.map(({ id, mode, questionRef, questions }) => ({
    id, mode, questionRef, questions: questions.map(({ id, answerIds, canSubmit }) => ({ id, answerIds: canSubmit ? answerIds : [] })),
  })), [sections]);
  const [{ progress, hasSavedProgress }, setProgress] = useState(() => {
    const stored = storedProgress(key);
    return { progress: initialize_lesson_progress(stored, false), hasSavedProgress: stored !== "null" };
  });
  const [unsaved, setUnsaved] = useState(false);
  const latest = useRef(progress);
  const invalid = useMemo(() => [...issues.keys()], [issues]);
  const playback = useMemo(() => lesson_playback(progress, rules, invalid, false) as StudyPlayback, [progress, rules, invalid]);

  function update(action: StudyProgressAction) {
    let next = update_lesson_progress(latest.current, storedProgress(key), action);
    if (next === undefined) return false;
    if (action.kind === "check_answers" && playback.questionsOnly && !issues.has(action.stepId)) {
      const checked = lesson_playback(next, rules, invalid, false) as StudyPlayback;
      if (rules[checked.index]?.id === action.stepId && !checked.awaitingAnswers && !checked.read) {
        next = update_lesson_progress(next, undefined, { kind: "read", stepId: action.stepId }) ?? next;
      }
    }
    latest.current = next;
    let saved = false;
    try {
      localStorage.setItem(key, next);
      saved = true;
      setUnsaved(false);
    }
    catch { setUnsaved(true); }
    setProgress(current => ({ progress: next, hasSavedProgress: current.hasSavedProgress || saved }));
    return true;
  }

  return [playback, update, unsaved, hasSavedProgress] as const;
}
