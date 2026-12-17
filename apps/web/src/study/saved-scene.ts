import type { LessonScene, LessonStep } from "./contract";
import { lessonSceneFields } from "./contract";

export function applySavedScene(step: LessonStep, { modelIds, targetId, visibleIds, view, sceneRef }: LessonScene & { sceneRef?: string }): LessonStep {
  return { ...step, kind: "observe", modelIds, targetId, visibleIds, view, sceneRef };
}

export function restoreSavedScene(step: LessonStep, scene: LessonScene | undefined, modelIds: string[]): LessonStep {
  return applySavedScene(step, lessonSceneFields(scene, modelIds));
}
