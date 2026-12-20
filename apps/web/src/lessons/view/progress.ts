import { useMemo } from "react";
import type { LessonStep } from "../../shared/study/contract";
import { useStudyProgress } from "../../shared/study/progress";
import type { StudyPlayback, StudyProgressAction } from "../../shared/study/progress";

export function useLessonProgress(lessonId: string, steps: readonly LessonStep[], issues: ReadonlyMap<string, unknown>) {
  const rules = useMemo(() => steps.map(({ id }) => ({ id, mode: "content", questions: [] })), [steps]);
  return useStudyProgress<StudyPlayback, StudyProgressAction>("soma.lesson-progress-v1:" + lessonId, rules, issues);
}
