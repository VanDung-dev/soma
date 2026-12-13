import { useMemo } from "react";
import type { LessonStep } from "../../study/contract";
import { useStudyProgress } from "../../study/progress";
import type { StudyPlayback, StudyProgressAction } from "../../study/progress";
import type { LessonReaderMode } from "../../study/screen";

type Playback = StudyPlayback & { reading: boolean; readingDurationMs: number };

export function useLessonProgress(lessonId: string, mode: LessonReaderMode, steps: readonly LessonStep[],
  issues: ReadonlyMap<string, unknown>, initialStepId?: string) {
  const rules = useMemo(() => steps.map(({ id }) => ({ id, mode: "content", questions: [] })), [steps]);
  return useStudyProgress<Playback, StudyProgressAction>("soma.lesson-progress-v1:" + lessonId, mode, rules, issues, initialStepId);
}
