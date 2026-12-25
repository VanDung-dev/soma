import { lessonSceneFields, lessonText } from "./contract";
import type { LessonLocale, LessonScene, LessonStep } from "./contract";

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
