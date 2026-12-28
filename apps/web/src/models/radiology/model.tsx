import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import type { Catalog } from "../../shared/catalog/types";
import { useLanguage } from "../../shared/i18n";
import type { AxialCommand, AxialSnapshot, AxialTissueIds } from "../../shared/viewer/contracts";
import type { ViewerRuntime } from "../../shared/viewer/runtime";
import type { PlasticModel } from "../../content/content";
import { viewportInFrame } from "../../shared/viewer/layout";
import { ViewerOrientation } from "../../shared/viewer/orientation-axes";
import { useViewerSession } from "../../shared/viewer/use-viewer-session";
import { useCameraKeys } from "../../shared/keyboard/use-camera-keys";
import { ViewerStatusNotice } from "../../shared/viewer/viewer-status";
import { initialRadiologyRegion, plasticMetersPerUnit } from "./regions";

export type RadiologyControls = (command: AxialCommand) => boolean;

export type PlasticRadiologySource = {
  data: PlasticModel;
  start: (viewer: ViewerRuntime) => Promise<void>;
};

export function RadiologyModel({ catalog, capture, ref, onSnapshot, hudControls, plastic }: {
  catalog: Catalog;
  plastic?: PlasticRadiologySource;
  capture: RefObject<HTMLCanvasElement | null>;
  ref: Ref<RadiologyControls>;
  onSnapshot: (snapshot: AxialSnapshot) => void;
  hudControls: ReactNode;
}) {
  const { t } = useLanguage();
  const { graphics, fps, orientation, runtime, session, state, connect, disconnect } = useViewerSession(catalog);
  const [scene, setScene] = useState<"loading" | "ready" | "failed">("loading");
  const host = useRef<HTMLDivElement>(null);
  const focusFrame = useRef<HTMLDivElement>(null);
  const { sourceIds, modelIds, tissues } = useMemo(() => {
    if (plastic) {
      const scan: { sourceIds: string[]; tissues: AxialTissueIds; missing: string[] } = plastic.data.radiology();
      if (scan.missing.length) console.warn("Pack structures missing for CT and MRI tissues", scan.missing);
      return { sourceIds: scan.sourceIds, tissues: scan.tissues, modelIds: catalog.roots.map(root => root.id) };
    }
    const modelIds = catalog.roots.filter(root => root.model && root.id !== "collection:f507b0b2677b8d3c").map(root => root.id);
    const sourceIds = [...new Set(modelIds.flatMap(id => catalog.members(id)))];
    return { sourceIds, modelIds, tissues: {
      bone: catalog.members("collection:baf3076d0495a617"),
      vascular: catalog.members("collection:6615dc5923dfcc27"),
      bloodWall: [],
      organ: [],
      lung: catalog.members("collection:563064b4625834fd"),
      fluid: [
        ...catalog.members("collection:3bd5ba004257bcbd"),
        ...catalog.members("collection:31cfd4e2e22d1ef4"),
        ...catalog.members("collection:91031a7550ee7452"),
        "za:ca9d07979ec66c1b",
      ],
      membrane: [],
      fat: [],
      skin: [],
      arachnoid: [],
      airway: [],
      dura: [],
      bronchus: [],
      brain: [],
    } };
  }, [catalog, plastic]);
  const ready = scene === "ready" && !state.error;
  const busy = scene === "loading" && !state.error;
  const send = useCallback((command: AxialCommand) => {
    const snapshot = runtime.current?.runAxial(command);
    if (!snapshot) return false;
    onSnapshot(snapshot);
    return true;
  }, [onSnapshot, runtime]);

  useImperativeHandle(ref, () => send, [send]);

  useCameraKeys(!ready, session.control, host);

  useEffect(() => {
    const element = host.current;
    const frame = focusFrame.current;
    const image = capture.current;
    if (!element || !frame || !image) return;
    let active = true;
    const viewer = connect(element, {
      viewport: () => viewportInFrame(element, frame),
      viewportElement: frame,
      onPick: id => { send({ kind: "select", id }); },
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
          region: plastic ? initialRadiologyRegion.plasticLimits : initialRadiologyRegion.limits,
          metersPerUnit: plastic ? plasticMetersPerUnit : 1,
          tissues,
        },
      },
    });
    const loading = plastic ? plastic.start(viewer) : viewer.start(catalog, modelIds);
    void loading.then(() => {
      if (!active || session.getSnapshot().error) return;
      setScene(send({ kind: "finish" }) ? "ready" : "failed");
    });
    return () => {
      active = false;
      disconnect(viewer);
    };
  }, [capture, catalog, connect, disconnect, modelIds, plastic, send, session, sourceIds, tissues]);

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
        {hudControls}
      </div>
    </div>
  </>;
}
