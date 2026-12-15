import { useMemo } from "react";
import type { LessonStep } from "../../study/contract";
import { useStudyProgress } from "../../study/progress";
import type { StudyPlayback, StudyProgressAction } from "../../study/progress";

type Playback = StudyPlayback & { reading: boolean; readingDurationMs: number };

export function useLessonProgress(lessonId: string, steps: readonly LessonStep[], issues: ReadonlyMap<string, unknown>) {
  const rules = useMemo(() => steps.map(({ id }) => ({ id, mode: "content", questions: [] })), [steps]);
  return useStudyProgress<Playback, StudyProgressAction>("soma.lesson-progress-v1:" + lessonId, rules, issues);
}
