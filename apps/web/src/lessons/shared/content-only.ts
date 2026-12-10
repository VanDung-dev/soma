import { lessonSceneStep } from "../../study/contract";
import type { Lesson, LessonStep } from "../../study/contract";

export function lessonContentOnly(lesson: Lesson): Lesson {
  const hasQuestions = (step: LessonStep) => step.questions !== undefined || !!step.questionRef
    || step.mode === "questions" || step.mode === "content_questions";
  if (!lesson.steps.some(hasQuestions)) return lesson;

  const removed = new Set(lesson.steps.filter(step => hasQuestions(step)
    && !step.instruction.vi.trim() && !step.instruction.en.trim()).map(step => step.id));
  const steps = lesson.steps.flatMap((step, index): LessonStep[] => {
    if (removed.has(step.id)) return [];
    const { questions, questionRef, ...contentStep } = { ...step, mode: "content" as const };
    if (contentStep.kind !== "text" || !removed.size) return [contentStep];
    const inherited = lessonSceneStep(lesson, index);
    if (!inherited || !removed.has(inherited.id)) return [contentStep];
    const { modelIds, targetId, visibleIds, view, sceneRef } = inherited;
    return [{ ...contentStep, kind: "observe", modelIds, targetId, visibleIds, view, sceneRef }];
  });
  return { ...lesson, steps };
}
