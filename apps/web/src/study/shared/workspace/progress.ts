import { useMemo, useRef, useState } from "react";
import { initialize_lesson_progress, lesson_playback, update_lesson_progress } from "../../../content/content.js";

export type StudyProgressAction = { kind: "jump"; stepId?: string } | { kind: "advance"; stepId: string; nextStepId?: string };

export type StudyPlayback = {
  index: number;
  complete: boolean;
  read: boolean;
  nextLocked: boolean;
  rows: { read: boolean; locked: boolean }[];
};

type ProgressRule = { id: string; mode?: string; questionRef?: string; questions: readonly { id: string; answerIds: readonly string[] }[] };

function storedProgress(key: string) {
  try { return localStorage.getItem(key) ?? "null"; }
  catch { return "null"; }
}

export function useStudyProgress<P extends StudyPlayback, A extends { kind: string }>(
  key: string, rules: readonly ProgressRule[], issues: ReadonlyMap<string, unknown>,
) {
  const [{ progress, hasSavedProgress }, setProgress] = useState(() => {
    const stored = storedProgress(key);
    return { progress: initialize_lesson_progress(stored, false), hasSavedProgress: stored !== "null" };
  });
  const [unsaved, setUnsaved] = useState(false);
  const latest = useRef(progress);
  const invalid = useMemo(() => [...issues.keys()], [issues]);
  const playback = useMemo(() => lesson_playback(progress, rules, invalid, false) as P, [progress, rules, invalid]);

  function update(action: A, afterUpdate?: (progress: string) => string) {
    const updated = update_lesson_progress(latest.current, storedProgress(key), action);
    if (updated === undefined) return false;
    const next = afterUpdate ? afterUpdate(updated) : updated;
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
