import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type Ref, type RefObject } from "react";
import type { Catalog } from "../catalog/types";
import { useLanguage } from "../i18n";
import { useGraphicsSettings } from "../pages/use-graphics-settings";
import type { AxialCommand, AxialSnapshot } from "../viewer/contracts";
import { viewportInFrame } from "../viewer/layout";
import { ViewerOrientation, type OrientationAxesHandle } from "../viewer/orientation-axes";
import { ViewerRuntime } from "../viewer/runtime";
import { StudySession } from "../viewer/session";
import { useCameraKeys } from "../viewer/use-camera-keys";
import { ViewerStatusNotice } from "../viewer/viewer-status";
import type { RadiologySeries } from "./series";

export type RadiologyControls = (command: AxialCommand) => void;

export function RadiologyModel({ catalog, series, capture, ref, onSnapshot }: {
  catalog: Catalog;
  series: RadiologySeries;
  capture: RefObject<HTMLCanvasElement | null>;
  ref: Ref<RadiologyControls>;
  onSnapshot: (snapshot: AxialSnapshot) => void;
}) {
  const { t } = useLanguage();
  const [graphics] = useGraphicsSettings();
  const [scene, setScene] = useState<"loading" | "ready" | "failed">("loading");
  const [fps, setFps] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const focusFrame = useRef<HTMLDivElement>(null);
  const orientation = useRef<OrientationAxesHandle>(null);
  const runtime = useRef<ViewerRuntime>(null);
  const session = useMemo(() => new StudySession(catalog), [catalog]);
  const { sourceIds, modelIds } = useMemo(() => {
    const excluded = new Set(series.excludedIds);
    const sourceIds = [...new Set([series.targetId, ...(series.additionalTargetIds ?? [])]
      .flatMap(id => catalog.members(id)))].filter(id => !excluded.has(id));
    return {
      sourceIds,
      modelIds: catalog.lessonSceneModels({ modelId: "", modelIds: series.modelIds },
        { targetId: series.targetId, visibleIds: sourceIds }),
    };
  }, [catalog, series]);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const ready = scene === "ready" && !state.error;
  const busy = scene === "loading" && !state.error;
  const send = useCallback((command: AxialCommand) => {
    const snapshot = runtime.current?.runAxial(command);
    if (!snapshot) return false;
    onSnapshot(snapshot);
    return true;
  }, [onSnapshot]);

  useImperativeHandle(ref, () => send, [send]);

  useCameraKeys(!ready, session.control, host);

  useEffect(() => {
    const element = host.current;
    const frame = focusFrame.current;
    const image = capture.current;
    if (!element || !frame || !image) return;
    let active = true;
    const viewer = new ViewerRuntime(element, {
      viewport: () => viewportInFrame(element, frame),
      viewportElement: frame,
      onState: session.updateViewer,
      onPick: id => { send({ kind: "select", id }); },
      onOrientation: axes => orientation.current?.update(axes),
      onFps: setFps,
      allowBoxSelection: false,
      allowSeparation: false,
      preserveCameraOnResize: true,
      animateInitialReconstruction: false,
      background: true,
      axial: { canvas: image, sourceIds, landmarkIds: [...(series.landmarkIds ?? sourceIds)] },
    });
    runtime.current = viewer;
    session.connect(viewer);
    void viewer.start(catalog, modelIds).then(() => {
      if (!active || session.getSnapshot().error) return;
      const finished = send({ kind: "finish" });
      const ready = finished && (series.initialPosition === undefined
        || send({ kind: "position", position: series.initialPosition }));
      setScene(ready ? "ready" : "failed");
    });
    return () => {
      active = false;
      runtime.current = null;
      session.disconnect(viewer);
      viewer.dispose();
    };
  }, [capture, catalog, modelIds, send, series, session, sourceIds]);

  useEffect(() => { runtime.current?.setGraphics(graphics); }, [graphics, session]);

  return <>
    <div className="model-canvas" ref={host} aria-label={t("radiology.model")} aria-busy={busy} />
    <div className="model-focus-frame radiology-focus-frame" ref={focusFrame}>
      <ViewerOrientation orientation={orientation} showAxes={graphics.showAxes} disabled={!ready}
        fps={graphics.showFps ? fps : undefined} onControl={session.control} />
      {(state.error || busy || scene === "failed") && <div className="model-hud">
        {(state.error || busy) && <ViewerStatusNotice state={state} totalSystems={modelIds.length} />}
        {scene === "failed" && !state.error && <p className="model-status model-error" role="alert">{t("viewer.error.process")}</p>}
      </div>}
    </div>
  </>;
}
