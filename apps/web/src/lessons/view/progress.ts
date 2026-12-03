import { useMemo, useRef, useState } from "react";
import { initialize_lesson_progress, lesson_playback, update_lesson_progress } from "../../content/content.js";
import type { LessonQuestionDisplay, LessonStep } from "../shared/contract";
import type { LessonReaderMode } from "../shared/screen";

type ProgressAction = { kind: "jump"; stepId?: string } | { kind: "finish" } | { kind: "read"; stepId: string }
  | { kind: "check_answers"; stepId: string; answers: { questionId: string; answerIds: readonly string[]; choiceIds: readonly string[] }[] }
  | { kind: "reset_answers"; stepId: string };

type Playback = {
  index: number;
  complete: boolean;
  read: boolean;
  reading: boolean;
  readingDurationMs: number;
  awaitingAnswers: boolean;
  nextLocked: boolean;
  showQuestions: boolean;
  correctQuestions: string[];
  rows: { read: boolean; locked: boolean }[];
};

function storedProgress(key: string) {
  try { return localStorage.getItem(key) ?? "null"; }
  catch { return "null"; }
}

export function useLessonProgress(lessonId: string, mode: LessonReaderMode, steps: readonly (Pick<LessonStep, "id" | "mode" | "questionRef"> & {
  questions: readonly LessonQuestionDisplay[];
})[],
  issues: ReadonlyMap<string, unknown>, initialStepId?: string) {
  const key = `soma.lesson-progress-v1:${lessonId}`;
  const preview = mode === "preview";
  const [{ progress, hasSavedProgress }, setProgress] = useState(() => {
    const stored = storedProgress(key);
    return { progress: initialize_lesson_progress(stored, preview, initialStepId), hasSavedProgress: !preview && stored !== "null" };
  });
  const [unsaved, setUnsaved] = useState(false);
  const latest = useRef(progress);
  const rules = useMemo(() => steps.map(({ id, mode, questionRef, questions }) => ({
    id, mode, questionRef, questions: questions.map(({ id, answerIds, canSubmit }) => ({ id, answerIds: canSubmit ? answerIds : [] })),
  })), [steps]);
  const invalid = useMemo(() => [...issues.keys()], [issues]);
  const playback = useMemo(() => lesson_playback(progress, rules, invalid, preview) as Playback, [progress, rules, invalid, preview]);

  function update(action: ProgressAction) {
    const next = update_lesson_progress(latest.current, preview ? undefined : storedProgress(key), action);
    if (next === undefined) return false;
    latest.current = next;
    let saved = false;
    if (!preview) {
      try {
        localStorage.setItem(key, next);
        saved = true;
        setUnsaved(false);
      }
      catch { setUnsaved(true); }
    }
    setProgress(current => ({ progress: next, hasSavedProgress: current.hasSavedProgress || saved }));
    return true;
  }

  return [playback, update, unsaved, hasSavedProgress] as const;
}
