import { useMemo } from "react";
import { lesson_playback, update_lesson_progress } from "../../content/content.js";
import { useStudyProgress } from "../../study/progress";
import type { StudyPlayback, StudyProgressAction } from "../../study/progress";
import type { LessonReaderMode } from "../../study/screen";
import type { LessonQuestionDisplay, LessonStep } from "../shared/contract";

type ProgressAction = StudyProgressAction
  | { kind: "check_answers"; stepId: string; answers: { questionId: string; answerIds: readonly string[]; choiceIds: readonly string[] }[] }
  | { kind: "reset_answers"; stepId: string };

type Playback = StudyPlayback & { awaitingAnswers: boolean; showQuestions: boolean; correctQuestions: string[] };

export function useLessonProgress(lessonId: string, mode: LessonReaderMode, steps: readonly (Pick<LessonStep, "id" | "mode" | "questionRef"> & {
  questions: readonly LessonQuestionDisplay[];
})[], issues: ReadonlyMap<string, unknown>, initialStepId?: string) {
  const rules = useMemo(() => steps.map(({ id, mode, questionRef, questions }) => ({
    id, mode, questionRef, questions: questions.map(({ id, answerIds, canSubmit }) => ({ id, answerIds: canSubmit ? answerIds : [] })),
  })), [steps]);
  const invalid = useMemo(() => [...issues.keys()], [issues]);
  const [playback, updateProgress, unsaved, hasSavedProgress] = useStudyProgress<Playback, ProgressAction>(
    "soma.quiz-progress-v1:" + lessonId, mode, rules, issues, initialStepId,
  );

  function update(action: ProgressAction, finishSectionWhenCorrect = false) {
    if (!finishSectionWhenCorrect || mode === "preview" || action.kind !== "check_answers" || issues.has(action.stepId)) {
      return updateProgress(action);
    }
    return updateProgress(action, next => {
      const checked = lesson_playback(next, rules, invalid, false) as Playback;
      if (steps[checked.index]?.id === action.stepId && !checked.awaitingAnswers && !checked.read) {
        return update_lesson_progress(next, undefined, { kind: "read", stepId: action.stepId }) ?? next;
      }
      return next;
    });
  }

  return [playback, update, unsaved, hasSavedProgress] as const;
}
