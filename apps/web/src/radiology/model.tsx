import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref, type RefObject } from "react";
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
import { initialRadiologyRegion } from "./regions";

export type RadiologyControls = (command: AxialCommand) => boolean;

export function RadiologyModel({ catalog, capture, ref, onSnapshot, positionControl }: {
  catalog: Catalog;
  capture: RefObject<HTMLCanvasElement | null>;
  ref: Ref<RadiologyControls>;
  onSnapshot: (snapshot: AxialSnapshot) => void;
  positionControl: ReactNode;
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
    const modelIds = catalog.roots.filter(root => root.model && root.id !== "collection:f507b0b2677b8d3c").map(root => root.id);
    const sourceIds = [...new Set(modelIds.flatMap(id => catalog.members(id)))];
    return { sourceIds, modelIds };
  }, [catalog]);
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
      axial: {
        canvas: image,
        sourceIds,
        settings: {
          plane: "axial",
          technique: "ct",
          position: 50,
          clipped: true,
          region: initialRadiologyRegion.limits,
          tissues: {
            bone: catalog.members("collection:baf3076d0495a617"),
            vascular: catalog.members("collection:6615dc5923dfcc27"),
            lung: catalog.members("collection:563064b4625834fd"),
            fluid: [
              ...catalog.members("collection:3bd5ba004257bcbd"),
              ...catalog.members("collection:31cfd4e2e22d1ef4"),
              ...catalog.members("collection:91031a7550ee7452"),
              "za:ca9d07979ec66c1b",
            ],
          },
        },
      },
    });
    runtime.current = viewer;
    session.connect(viewer);
    void viewer.start(catalog, modelIds).then(() => {
      if (!active || session.getSnapshot().error) return;
      setScene(send({ kind: "finish" }) ? "ready" : "failed");
    });
    return () => {
      active = false;
      runtime.current = null;
      session.disconnect(viewer);
      viewer.dispose();
    };
  }, [capture, catalog, modelIds, send, session, sourceIds]);

  useEffect(() => { runtime.current?.setGraphics(graphics); }, [graphics, session]);

  return <>
    <div className="model-canvas" ref={host} aria-label={t("radiology.model")} aria-busy={busy} />
    <div className="model-focus-frame radiology-focus-frame">
      <div className="radiology-model-view" ref={focusFrame}>
        <ViewerOrientation orientation={orientation} showAxes={graphics.showAxes} disabled={!ready}
          fps={graphics.showFps ? fps : undefined} onControl={session.control} />
      </div>
      <div className="model-hud">
        {(state.error || busy) && <ViewerStatusNotice state={state} totalSystems={modelIds.length} />}
        {scene === "failed" && !state.error && <p className="model-status model-error" role="alert">{t("viewer.error.process")}</p>}
        {positionControl}
      </div>
    </div>
  </>;
}
