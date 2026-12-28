import { useEffect, useRef, useState } from "react";
import type { Catalog, LessonSceneVisibilityEdit } from "../../../shared/catalog/types";
import { lessonSceneFields } from "../../shared/contract";
import type { LessonScene } from "../../shared/contract";
import type { EditorSceneHandle } from "../../shared/viewer/editor-scene";

type SettingsScene = LessonScene & { modelIds: string[]; visibleIds: string[]; sceneRef?: string };

export function useModelSettings({ catalog, selected, captureScene, onEdit }: {
  catalog: Catalog;
  selected?: string;
  captureScene: () => ReturnType<EditorSceneHandle["capture"]>;
  onEdit: () => void;
}) {
  const [scene, setScene] = useState<SettingsScene>();
  const [revealPart, setRevealPart] = useState<{ id: string; target?: boolean }>();
  const [resetVersion, setResetVersion] = useState(0);
  const [reloadVersion, setReloadVersion] = useState(0);
  const moved = useRef(false);
  const original = useRef<SettingsScene>(undefined);
  useEffect(() => { setScene(undefined); moved.current = false; }, [selected]);

  const resetView = () => setResetVersion(value => value + 1);

  function begin(initial?: SettingsScene) {
    moved.current = false;
    original.current = initial;
    setScene(initial);
  }

  function change(next: SettingsScene) {
    onEdit();
    moved.current = false;
    setScene(next);
  }

  function close() {
    begin();
    setRevealPart(undefined);
    resetView();
  }

  function replace(source: LessonScene, modelIds: string[], sceneRef?: string) {
    change({ modelIds, targetId: source.targetId, view: source.view, visibleIds: catalog.lessons.visibleIds(source), sceneRef });
    setRevealPart(undefined);
    resetView();
  }

  function editVisibility(edit: LessonSceneVisibilityEdit) {
    if (!scene) return false;
    const live = moved.current ? captureScene() : undefined;
    if (moved.current && !live) return false;
    const [modelIds, targetId, visibleIds] = catalog.lessons.editVisibility(scene.modelIds, scene.targetId, scene.visibleIds, edit);
    change({ ...scene, modelIds, targetId, visibleIds, view: live?.view ?? scene.view, sceneRef: undefined });
    return true;
  }

  function reload() {
    const live = scene && captureScene();
    if (!live) return;
    change({ ...scene, view: live.view });
    setReloadVersion(value => value + 1);
  }

  function capture() {
    if (!scene) return;
    if (!scene.modelIds.length) return lessonSceneFields(undefined, []);
    const live = moved.current ? captureScene() : undefined;
    if (moved.current && !live) return;
    return lessonSceneFields({ targetId: scene.targetId, visibleIds: scene.visibleIds, view: live?.view ?? scene.view,
      sceneRef: live ? undefined : scene.sceneRef }, scene.modelIds);
  }

  return {
    scene, open: !!scene, revealPart, setRevealPart, resetVersion, resetView, reloadVersion,
    begin, close, replace, editVisibility, reload, capture,
    markMoved: () => { moved.current = true; },
    hasUnapplied: () => !!scene && (moved.current || scene !== original.current),
  };
}
