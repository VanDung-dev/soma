import type { LessonScene, LessonStep } from "../../study/contract";
import { lessonSceneFields } from "../../study/contract";

export function restoreSavedScene(step: LessonStep, scene: LessonScene | undefined, modelIds: string[]): LessonStep {
  return { ...step, kind: "observe", ...lessonSceneFields(scene, modelIds) };
}
