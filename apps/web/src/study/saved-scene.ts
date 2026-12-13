import type { LessonScene, LessonStep } from "./contract";
import { lessonSceneFields } from "./contract";

export function restoreSavedScene(step: LessonStep, scene: LessonScene | undefined, modelIds: string[]): LessonStep {
  return { ...step, kind: "observe", ...lessonSceneFields(scene, modelIds) };
}
