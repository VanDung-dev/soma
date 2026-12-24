import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Catalog } from "../../../shared/catalog/types";
import { useCameraKeys } from "../../../shared/keyboard/use-camera-keys";
import { useViewerSession } from "../../../shared/viewer/use-viewer-session";
import type { ViewerHold } from "../../../shared/viewer/contracts";
import { viewportInFrame } from "../../../shared/viewer/layout";
import { shortcutAction } from "../../../shared/keyboard/shortcuts";
import type { LessonScene } from "../contract";

export function useLessonSceneVisibleIds(catalog: Catalog, scene?: Pick<LessonScene, "targetId" | "visibleIds">) {
  const { targetId, visibleIds } = scene ?? {};
  return useMemo(() => catalog.lessonSceneVisibleIds(targetId === undefined ? undefined : { targetId, visibleIds }),
    [catalog, targetId, visibleIds]);
}

export function useLessonViewer({ catalog, modelIds, scene, visible, sceneUsable = true, sectionId, resetVersion, authoring, labelIds }: {
  catalog: Catalog;
  modelIds: readonly string[];
  scene?: Pick<LessonScene, "targetId" | "visibleIds" | "view">;
  visible: boolean;
  sceneUsable?: boolean;
  sectionId?: string | null;
  resetVersion?: number;
  labelIds?: readonly string[];
  authoring?: { onHide: (ids: string[]) => void; onCameraChange?: () => void };
}) {
  const host = useRef<HTMLDivElement>(null);
  const focusFrame = useRef<HTMLDivElement>(null);
  const labelNodes = useRef(new Map<string, HTMLElement>());
  const [hold, setHold] = useState<ViewerHold | null>(null);
  const [snapTarget, setSnapTarget] = useState("");
  const ids = useLessonSceneVisibleIds(catalog, scene);
  const view = scene?.view;
  const editing = !!authoring;
  const modelKey = modelIds.join(",");
  const canSelect = useEffectEvent(() => !!authoring && visible);
  const cameraChanged = useEffectEvent(() => authoring?.onCameraChange?.());
  const sessionKey = editing ? "" : modelKey;
  const { graphics, fps, orientation, runtime, session, state, connect, disconnect } = useViewerSession(catalog, sessionKey);
  const sceneScope = useMemo(() => ({ sectionId, scene, session }), [sectionId, scene, session]);
  const [failedScene, setFailedScene] = useState<typeof sceneScope>();
  const sceneFailed = failedScene === sceneScope;
  const canApplyScene = !state.building && !state.error;
  const ready = canApplyScene && !sceneFailed;
  useCameraKeys(!modelKey || state.building || state.error, session.control, host);
  const hide = useEffectEvent((hiddenIds: string[]) => {
    if (!authoring || !visible || !session.changeVisibility(hiddenIds, false)) return false;
    authoring.onHide(hiddenIds);
    return true;
  });

  useEffect(() => {
    if (!host.current) return;
    const canvasHost = host.current;
    const viewportFrame = focusFrame.current;
    const viewer = connect(canvasHost, {
      viewport: () => viewportFrame ? viewportInFrame(canvasHost, viewportFrame) : [0.04, 0.04, 0.92, 0.92],
      viewportElement: viewportFrame ?? undefined,
      onCameraChange: cameraChanged,
      onPick: session.pick,
      onHide: ids => hide(ids),
      onHold: setHold,
      onSnap: setSnapTarget,
      onStructureLabels: (ids, positions) => {
        const frame = viewportFrame?.getBoundingClientRect();
        const area = canvasHost.getBoundingClientRect();
        ids.forEach((id, index) => {
          const node = labelNodes.current.get(id);
          if (!node) return;
          const projectedX = positions[index * 2];
          const projectedY = positions[index * 2 + 1];
          if (!frame?.width || !frame.height || projectedX === undefined || projectedY === undefined
            || !Number.isFinite(projectedX) || !Number.isFinite(projectedY)) {
            node.hidden = true;
            return;
          }
          const x = (area.left + projectedX * area.width - frame.left) / frame.width;
          const y = (area.top + projectedY * area.height - frame.top) / frame.height;
          node.style.setProperty("--anchor-x", String(x));
          node.style.setProperty("--anchor-y", String(y));
          node.style.left = `${x * 100}%`;
          node.style.top = `${y * 100}%`;
          node.hidden = false;
        });
      },
      canSeparate: () => false,
      canSelect,
      preserveCameraOnResize: true,
      animateInitialReconstruction: false,
      background: true,
    });
    const keyDown = (event: KeyboardEvent) => {
      if (canSelect() && shortcutAction(event) === "restore") {
        event.preventDefault();
        session.restoreStructure("");
      }
    };
    canvasHost.addEventListener("keydown", keyDown);
    return () => {
      canvasHost.removeEventListener("keydown", keyDown);
      disconnect(viewer);
    };
  }, [session, connect, disconnect]);
  useEffect(() => {
    runtime.current?.setStructureLabels(visible && labelIds ? labelIds : []);
  }, [visible, labelIds, session]);
  useEffect(() => {
    const viewer = runtime.current;
    if (!viewer) return;
    const requestedIds = modelKey ? modelKey.split(",") : [];
    if (editing) void viewer.updateBackgroundModels(catalog, requestedIds, () => session.getSnapshot().visibleIds);
    else void viewer.start(catalog, requestedIds);
  }, [catalog, editing, modelKey, session]);
  const resize = useCallback(() => runtime.current?.resize(), []);
  const applyScene = useCallback(() => {
    const applied = session.applyScene(ids, view);
    if (!editing) setFailedScene(applied ? undefined : sceneScope);
    return applied;
  }, [session, ids, view, editing, sceneScope]);

  useEffect(() => {
    const animation = requestAnimationFrame(resize);
    return () => cancelAnimationFrame(animation);
  }, [visible, resize, session]);

  useLayoutEffect(() => {
    if (!visible || !sceneUsable) {
      if (state.structureIds.length) session.changeVisibility(state.structureIds, false, true);
      return;
    }
    if (!canApplyScene) return;
    const animation = requestAnimationFrame(applyScene);
    return () => cancelAnimationFrame(animation);
  }, [canApplyScene, visible, sceneUsable, applyScene, resetVersion, session, state.structureIds]);

  return { host, focusFrame, orientation, labelNodes, showAxes: graphics.showAxes, fps: graphics.showFps ? fps : undefined,
    session, state, hold, snapTarget, ids, ready, canApplyScene, sceneFailed, resize, applyScene };
}
