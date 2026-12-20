import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Catalog } from "../shared/catalog/types";
import { StructureTree } from "../shared/catalog/structure-tree";
import { StructureSearch, useStructureSearch } from "../shared/catalog/structure-search";
import { useCameraKeys } from "../shared/viewer/use-camera-keys";
import { MenuBar } from "./menu-bar";
import { ViewerOrientation } from "../shared/viewer/orientation-axes";
import { ExplodeControls } from "../shared/viewer/explode-controls";
import { HandCameraControls } from "./hand-camera-controls";
import { CameraDevicesContext, useCameraDevices } from "../shared/camera-devices";
import { WikipediaReader } from "./wikipedia-reader";
import { OpenStaxLink, OpenStaxReading } from "./openstax-reference";
import { useLanguage } from "../shared/preferences/i18n";
import { LineIcon } from "../shared/ui/icons";
import { canReadStructure } from "../shared/viewer/session";
import { useViewerSession } from "../shared/viewer/use-viewer-session";
import { ViewerHoldProgress, ViewerLoadingProgress, ViewerStatusNotice } from "../shared/viewer/viewer-status";
import type { ViewerHold } from "../shared/viewer/contracts";
import { measureViewport } from "./layout";
import { useWorkspacePanels } from "../shared/ui/use-workspace-panels";
import { SidebarToggle } from "../shared/ui/workspace-layout";
import { shortcutAction } from "../shared/preferences/shortcuts";
import { loadAnatomyHiddenIds, saveAnatomyHiddenIds } from "./study/storage";

export function ModelViewer({ catalog }: { catalog: Catalog }) {
  const { language, t } = useLanguage();
  const { graphics, fps, orientation, runtime, session, state, connect, disconnect } = useViewerSession(catalog);
  const [hold, setHold] = useState<ViewerHold | null>(null);
  const [snapTarget, setSnapTarget] = useState("");
  const { compactPanel: panel, setCompactPanel: setPanel, collapsedPanels, togglePanel, isOpen } = useWorkspacePanels<"catalog" | "information">(null);
  const [query, setQuery] = useState("");
  const [handCameraEnabled, setHandCameraEnabled] = useState(false);
  const [handCameraActive, setHandCameraActive] = useState(false);
  const sharedCameras = useContext(CameraDevicesContext);
  const localCameras = useCameraDevices(!sharedCameras);
  const cameras = sharedCameras ?? localCameras;
  const catalogId = useId();
  const informationId = useId();
  const menuBar = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const focusFrame = useRef<HTMLDivElement>(null);
  const catalogPanel = useRef<HTMLElement>(null);
  const informationPanel = useRef<HTMLElement>(null);
  const hud = useRef<HTMLDivElement>(null);
  const orientationHud = useRef<HTMLDivElement>(null);
  const restoredVisibility = useRef(false);
  const { structureIds, building, error, loadedSystems, selected, readingId, targetId,
    visibleIds, readerExpanded, explosionAmount, movingId, separatedIds, reveal, canGoBack, canGoForward } = state;
  const search = useStructureSearch(catalog, query, !building && !error);
  useCameraKeys(building || error, session.control);
  const roots = session.catalog.roots;
  const target = useMemo(() => targetId ? catalog.target(targetId) : undefined, [catalog, targetId]);
  const focusViewport = () => measureViewport({ host: host.current!, frame: focusFrame.current!,
    menu: menuBar.current!, catalog: catalogPanel.current!, information: informationPanel.current!, hud: hud.current! });

  useEffect(() => {
    let active = true;
    let hiddenIds: string[] | null = null;
    const viewer = connect(host.current!, { viewport: focusViewport, frameOverviewToWindow: true,
      onState: patch => {
        session.updateViewer(patch);
        if (!restoredVisibility.current && patch.structureIds?.length) {
          restoredVisibility.current = true;
          if (hiddenIds) session.restoreHiddenIds(hiddenIds);
        }
      }, onPick: id => {
        session.pick(id, { retargetExplosion: false });
        viewer.focusExplodedSelection();
      }, onHide: ids => session.changeVisibility(ids, false), onHold: setHold, onSnap: setSnapTarget });
    void loadAnatomyHiddenIds().catch(error => {
      console.error("Could not load Anatomy visibility", error);
      return null;
    }).then(async saved => {
      if (!active) return;
      hiddenIds = saved;
      await viewer.start(catalog);
    });
    return () => { active = false; disconnect(viewer); };
  }, [session, connect, disconnect]);
  useEffect(() => {
    if (!restoredVisibility.current) return;
    const hiddenIds = state.structureIds.filter(id => !state.visibleIds.has(id)).sort();
    void saveAnatomyHiddenIds(hiddenIds).catch(error => console.error("Could not save Anatomy visibility", error));
  }, [state.structureIds, state.visibleIds]);
  const performAction = useCallback((action: ReturnType<typeof shortcutAction>) => {
    if (!action) return;
    const current = session.getSnapshot();
    if (action === "catalog" || action === "information") {
      togglePanel(action);
    }
    else if (!current.building && !current.error) {
      if (action === "back") session.back();
      else if (action === "forward") session.forward();
      else if (action === "restore" && (current.movingId || current.separatedIds.size)) session.restoreStructure("");
    }
  }, [session, togglePanel]);
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      const action = shortcutAction(event);
      if (!action || action === "settings") return;
      event.preventDefault();
      performAction(action);
    };
    const frameKeyDown = (event: MessageEvent) => {
      const data = event.data;
      if (data?.type !== "wikipedia:shortcut" || typeof data.key !== "string" || typeof data.code !== "string"
        || typeof data.metaKey !== "boolean" || typeof data.ctrlKey !== "boolean" || typeof data.shiftKey !== "boolean"
        || ![...document.querySelectorAll<HTMLIFrameElement>("iframe.wikipedia-article")].some(frame => frame.contentWindow === event.source)) return;
      document.dispatchEvent(new KeyboardEvent("keydown", { key: data.key, code: data.code, metaKey: data.metaKey, ctrlKey: data.ctrlKey, shiftKey: data.shiftKey, bubbles: true, cancelable: true }));
    };
    document.addEventListener("keydown", keyDown);
    window.addEventListener("message", frameKeyDown);
    return () => { document.removeEventListener("keydown", keyDown); window.removeEventListener("message", frameKeyDown); };
  }, [performAction]);
  useEffect(() => {
    const panels = [catalogPanel.current!, informationPanel.current!];
    const centerControls = () => {
      for (const panel of panels) {
        panel.inert = !!panel.hidden || getComputedStyle(panel).pointerEvents === "none";
        panel.ariaHidden = String(panel.inert);
      }
      const viewport = focusViewport();
      if (!building && !error) runtime.current?.centerReader(readerExpanded && !informationPanel.current!.inert && !!informationPanel.current?.getClientRects().length, viewport);
    };
    let frame = 0;
    const animateControls = () => {
      frame = 0;
      centerControls();
      if (panels.some(panel => panel.getAnimations().some(animation => animation.playState === "running"))) frame = requestAnimationFrame(animateControls);
    };
    const startTransition = () => { if (!frame) frame = requestAnimationFrame(animateControls); };
    for (const panel of panels) panel.addEventListener("transitionrun", startTransition);
    const observer = new ResizeObserver(centerControls);
    for (const element of [host.current!, menuBar.current!, catalogPanel.current!, informationPanel.current!]) observer.observe(element);
    centerControls();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const panel of panels) panel.removeEventListener("transitionrun", startTransition);
    };
  }, [session, building, error, readerExpanded ? selected : "", readerExpanded, handCameraEnabled]);

  const focusStructures = useCallback((ids: string[], focusTarget?: string) => {
    if (!session.focus(ids, focusTarget)) return;
    setPanel(null);
  }, [session]);
  const selectedPart = useMemo(() => catalog.detail(readingId), [catalog, readingId, structureIds]);
  const snapPart = useMemo(() => catalog.detail(snapTarget), [catalog, snapTarget, structureIds]);
  const canReadReference = !!selectedPart && canReadStructure(state, readingId);
  const referenceName = canReadReference ? selectedPart.source_name : target?.source_name;
  const openstaxId = selectedPart?.source_id ?? target?.id ?? "";
  const openstaxReference = useMemo(() => catalog.openstaxReference(openstaxId), [catalog, openstaxId, structureIds]);
  const otherLanguage = language === "vi" ? "en" : "vi";
  const heading = selectedPart ? selectedPart.names[language] : target ? target.names[language] : t("information.defaultTitle");
  const otherHeading = selectedPart ? selectedPart.names[otherLanguage] : target ? target.names[otherLanguage] : "";
  const readerToggleLabel = t(readerExpanded ? "information.collapse" : "information.expand");
  const panelToggle = (target: "catalog" | "information", name: string) => {
    const expanded = isOpen(target);
    return <SidebarToggle expanded={expanded} controls={target === "catalog" ? catalogId : informationId}
      name={name} shortcut={target} onToggle={() => performAction(target)} />;
  };
  return (
    <>
      <MenuBar ref={menuBar} disabled={building || error} canGoBack={canGoBack} canGoForward={canGoForward}
        catalogToggle={panelToggle("catalog", t("catalog.heading"))} informationToggle={panelToggle("information", t("information.panel.label"))}
        cameraEnabled={handCameraEnabled} cameraActive={handCameraActive || cameras.accessActive} onCameraChange={setHandCameraEnabled}
        cameraAccessPending={cameras.requesting} onBack={session.back} onForward={session.forward} />
      <aside id={catalogId} ref={catalogPanel} className="catalog-panel" data-open={panel === "catalog"} data-collapsed={collapsedPanels.has("catalog")} aria-label={t("catalog.navigation.label")}>
        <div className="catalog-heading"><h2>{t("catalog.heading")}</h2><span>{t("catalog.systemCount", { count: catalog.groupCount })}</span></div>
        <div className="tree-actions">
          <button disabled={building || error} onClick={() => session.changeVisibility(structureIds, true)}>{t("catalog.showAll")}</button>
          <button disabled={building || error} onClick={() => session.changeVisibility(structureIds, false)}>{t("catalog.hideAll")}</button>
        </div>
        <StructureSearch query={query} onChange={setQuery} disabled={building || error} empty={!!search && !search.bestId} />
        <div className="catalog-tree">
          <StructureTree catalog={catalog} visibleIds={visibleIds} selected={selected} targetId={targetId} reveal={reveal} disabled={building || error}
            search={search} onVisibility={(ids, shown) => session.changeVisibility(ids, shown)} onFocus={focusStructures} onSelect={session.browseStructure}
            onTarget={session.browseTarget} />
        </div>
      </aside>
      <main id="workspace" tabIndex={-1}>
        <section className="anatomy-space" aria-label={t("viewer.section.label")}>
          <div className="model-canvas" ref={host} aria-busy={building && !error} />
          {hold && <ViewerHoldProgress key={hold.action} hold={hold} />}
          <div className="model-focus-frame" ref={focusFrame}>
            <HandCameraControls enabled={handCameraEnabled && !cameras.requesting} disabled={building || error} cameraDisabled={!!movingId || !!separatedIds.size} onControl={session.control}
              deviceId={cameras.deviceId} onCameraStarted={cameras.refresh} onCameraActiveChange={setHandCameraActive}
              sceneHost={host} interactionFrame={focusFrame} obstacles={[hud, catalogPanel, informationPanel, orientationHud]}
              onEnabledChange={setHandCameraEnabled} />
            <ViewerOrientation ref={orientationHud} orientation={orientation} showAxes={graphics.showAxes} disabled={building || error}
              onControl={session.control} fps={graphics.showFps ? fps : undefined} />
            <div ref={hud} className="model-hud">
              {snapPart && <div className="model-status model-snap-hint" role="status">
                {t("viewer.snapHint", { name: snapPart.names[language] })}
              </div>}
              {(movingId || separatedIds.size > 0) && <div className="model-status separation-status" role="status">
                <span>{t("context.dragHint")}</span>
              </div>}
              <ViewerStatusNotice state={state} totalSystems={roots.length} />
              {building && !error && <ViewerLoadingProgress loadedSystems={loadedSystems} totalSystems={roots.length} />}
              <ExplodeControls value={explosionAmount} disabled={building || error || !!movingId || !!separatedIds.size}
                locked={!!movingId || !!separatedIds.size} onChange={session.changeExplosion} />
            </div>
          </div>
        </section>
      </main>
      <aside id={informationId} ref={informationPanel} className={`information-panel${readerExpanded ? " reader-expanded" : ""}`} data-open={panel === "information"} data-collapsed={collapsedPanels.has("information")} aria-label={t("information.panel.label")}>
        <button type="button" className="panel-edge-toggle information-width-toggle" aria-expanded={readerExpanded} aria-controls={informationId}
          aria-label={readerToggleLabel} title={readerToggleLabel} onClick={session.toggleReader}>
          <LineIcon name="chevron-wide-right" size={24} />
        </button>
        <div className="information-panel-body">
          <header className="information-heading" data-structure-id={readingId || undefined}>
            <h2>{heading}</h2>
            {otherHeading && otherHeading !== heading && <p className="international-name" lang={otherLanguage}>{otherHeading}</p>}
          </header>
          <div className="information-content" id="information-content">
            <div className="information-details">
              {!selectedPart && target && !target.count && <p>{t("information.noLinkedModel")}</p>}
              {selectedPart ? <>
                {selectedPart.latin && <p className="latin-name" lang="la">{selectedPart.latin}</p>}
                <p className="collection-names">{selectedPart.collection_names.map(name => name[language]).join(" · ")}</p>
              </> : !target && <p className="information-overview">{t("information.overview")}</p>}
            </div>
            {referenceName ? <WikipediaReader key={referenceName} name={referenceName} expanded={readerExpanded}
              actions={<OpenStaxLink reference={openstaxReference} compact={!readerExpanded} />} />
              : openstaxReference && <div className="reader-actions"><OpenStaxLink reference={openstaxReference} compact={!readerExpanded} /></div>}
            <div className="model-credit">
              <div className="credit-sources">
                <a href={`${import.meta.env.BASE_URL}models/z-anatomy/ATTRIBUTION.md`} target="_blank" rel="noreferrer" aria-label={t("credit.link")} title={t("credit.summary")}>{readerExpanded ? t("credit.summary") : "Z-Anatomy"}</a>
                <OpenStaxReading reference={openstaxReference} compact={!readerExpanded} />
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
