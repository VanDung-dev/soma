import type { CatalogData } from "../../content/content";
import type { LessonSceneVisibilityEdit, StudyTarget } from "./types";

type SceneSelection = { targetId: string; modelIds?: readonly string[]; visibleIds?: readonly string[] };
type ModelSelection = { modelId: string; modelIds?: readonly string[] };
type LessonModelSelection = ModelSelection & {
  preloadModelIds?: readonly string[];
  scene?: SceneSelection;
  steps: readonly ({ kind: "text" } | (SceneSelection & { kind: "observe" }))[];
};

export class LessonScenes {
  private readonly data: CatalogData;
  constructor(data: CatalogData) { this.data = data; }
  visibleIds(scene?: SceneSelection): string[] { return this.data.lesson_scene_visible_ids(scene); }
  sceneModels({ modelId, modelIds }: ModelSelection, scene?: SceneSelection): string[] {
    return this.data.lesson_scene_models(modelId, modelIds, scene);
  }
  models({ modelId, modelIds, preloadModelIds, scene, steps }: LessonModelSelection): string[] {
    return this.data.lesson_models({ modelId, modelIds, preloadModelIds, scene,
      steps: steps.map(step => step.kind === "text" ? { kind: step.kind } : {
        kind: step.kind, targetId: step.targetId, modelIds: step.modelIds, visibleIds: step.visibleIds,
      }) });
  }
  targets(modelIds: readonly string[]): StudyTarget[] { return this.data.lesson_targets(modelIds); }
  editVisibility(modelIds: readonly string[], targetId: string, visibleIds: readonly string[],
    edit: LessonSceneVisibilityEdit): [modelIds: string[], targetId: string, visibleIds: string[]] {
    return this.data.edit_lesson_scene_visibility(modelIds, targetId, visibleIds, edit);
  }
}
