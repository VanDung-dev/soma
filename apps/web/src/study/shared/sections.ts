import { lessonSceneFields, lessonSceneStep, lessonText } from "./contract";
import type { Lesson, LessonLocale, LessonScene, LessonStep } from "./contract";

export function findLessonSection(steps: readonly LessonStep[], id: string | null | undefined) {
  return steps.findIndex(step => step.id === id);
}

export function lessonSectionAt(steps: readonly LessonStep[], index: number) {
  return {
    step: steps[index], previous: steps[index - 1], next: steps[index + 1],
    position: { current: index + 1, total: steps.length },
  };
}

export function lessonSectionTitle(step: LessonStep, { language, fallback }: LessonLocale, untitled: string) {
  return lessonText(step.title, language, fallback) || untitled;
}

export function applySavedScene(step: LessonStep, { modelIds, targetId, visibleIds, view, sceneRef }: LessonScene & { sceneRef?: string }): LessonStep {
  return { ...step, kind: "observe", modelIds, targetId, visibleIds, view, sceneRef };
}

export function restoreSavedScene(step: LessonStep, scene: LessonScene | undefined, modelIds: string[]): LessonStep {
  return applySavedScene(step, lessonSceneFields(scene, modelIds));
}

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
    return [applySavedScene(contentStep, inherited)];
  });
  return { ...lesson, steps };
}
