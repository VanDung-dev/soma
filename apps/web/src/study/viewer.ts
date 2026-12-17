import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Catalog } from "../catalog/types";
import type { OrientationAxesHandle } from "../viewer/orientation-axes";
import { StudySession } from "../viewer/session";
import { useCameraKeys } from "../viewer/use-camera-keys";
import type { ViewerHold } from "../viewer/contracts";
import { viewportInFrame } from "../viewer/layout";
import { ViewerRuntime } from "../viewer/runtime";
import { useGraphicsSettings } from "../pages/use-graphics-settings";
import { shortcutAction } from "../shortcuts";
import type { LessonScene } from "./contract";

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
  const [graphics] = useGraphicsSettings();
  const host = useRef<HTMLDivElement>(null);
  const focusFrame = useRef<HTMLDivElement>(null);
  const orientation = useRef<OrientationAxesHandle>(null);
  const runtime = useRef<ViewerRuntime | null>(null);
  const labelNodes = useRef(new Map<string, HTMLElement>());
  const [fps, setFps] = useState(0);
  const [hold, setHold] = useState<ViewerHold | null>(null);
  const [snapTarget, setSnapTarget] = useState("");
  const [sceneFailed, setSceneFailed] = useState(false);
  const ids = useLessonSceneVisibleIds(catalog, scene);
  const view = scene?.view;
  const editing = !!authoring;
  const modelKey = modelIds.join(",");
  const canSelect = useEffectEvent(() => !!authoring && visible);
  const cameraChanged = useEffectEvent(() => authoring?.onCameraChange?.());
  const sessionKey = editing ? "" : modelKey;
  const session = useMemo(() => new StudySession(catalog), [catalog, sessionKey]);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const ready = !state.building && !state.error && !sceneFailed;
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
    const viewer = new ViewerRuntime(canvasHost, {
      viewport: () => viewportFrame ? viewportInFrame(canvasHost, viewportFrame) : [0.04, 0.04, 0.92, 0.92],
      viewportElement: viewportFrame ?? undefined,
      onState: session.updateViewer,
      onCameraChange: cameraChanged,
      onPick: session.pick,
      onHide: ids => hide(ids),
      onHold: setHold,
      onSnap: setSnapTarget,
      onFps: setFps,
      onOrientation: axes => orientation.current?.update(axes),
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
    runtime.current = viewer;
    session.connect(viewer);
    return () => {
      canvasHost.removeEventListener("keydown", keyDown); session.disconnect(viewer); viewer.dispose();
      if (runtime.current === viewer) runtime.current = null;
    };
  }, [session]);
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
  useEffect(() => { runtime.current?.setGraphics(graphics); }, [graphics, session]);

  const resize = useCallback(() => runtime.current?.resize(), []);
  const applyScene = useCallback(() => session.applyScene(ids, view), [session, ids, view]);

  useEffect(() => {
    const animation = requestAnimationFrame(resize);
    return () => cancelAnimationFrame(animation);
  }, [visible, resize, session]);

  useLayoutEffect(() => {
    if (!visible || !sceneUsable) {
      if (state.structureIds.length) session.changeVisibility(state.structureIds, false, true);
      return;
    }
    if (!ready) return;
    const animation = requestAnimationFrame(() => {
      if (!applyScene() && !editing) setSceneFailed(true);
    });
    return () => cancelAnimationFrame(animation);
  }, [ready, visible, sceneUsable, editing, applyScene, sectionId, resetVersion, session, state.structureIds]);

  return { host, focusFrame, orientation, labelNodes, showAxes: graphics.showAxes, fps: graphics.showFps ? fps : undefined,
    session, state, hold, snapTarget, ids, ready, sceneFailed, resize, applyScene };
}
