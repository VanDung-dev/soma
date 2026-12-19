import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { desktopPanelQuery } from "../anatomy/layout";
import { useCatalog } from "../catalog/use-catalog";
import { translateMessage, useLanguage, type MessageKey } from "../i18n";
import { SidebarToggle, WorkspaceLayout, WorkspaceMenu } from "../pages/workspace-layout";
import { SettingsOptions, SettingsSwitch } from "../settings/controls";
import type { AxialSnapshot, ImagingTechnique, SlicePlane } from "../viewer/contracts";
import { RadiologyModel, type RadiologyControls } from "./model";
import { initialRadiologyRegion, radiologyRegions, type RadiologyRegion } from "./regions";
import "./style.css";

type Panel = "regions" | "scan";

const planeLabels: Record<SlicePlane, MessageKey> = {
  axial: "radiology.axial",
  coronal: "radiology.coronal",
  sagittal: "radiology.sagittal",
};
const sliceDirections: Record<SlicePlane, [MessageKey, MessageKey]> = {
  axial: ["radiology.superior", "radiology.inferior"],
  coronal: ["radiology.anterior", "radiology.posterior"],
  sagittal: ["radiology.right", "radiology.left"],
};
const techniqueLabels: Record<ImagingTechnique, MessageKey> = {
  ct: "radiology.ct",
  mri: "radiology.mri",
  angiography: "radiology.angiography",
  radiograph: "radiology.radiograph",
  mammogram: "radiology.mammogram",
};
export function RadiologyPage() {
  const { language, t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Radiology catalog initialization failed");
  const [region, setRegion] = useState(initialRadiologyRegion);
  const [slice, setSlice] = useState<AxialSnapshot>();
  const [showPins, setShowPins] = useState(true);
  const [desktop, setDesktop] = useState(() => globalThis.window?.matchMedia?.(desktopPanelQuery).matches ?? true);
  const [panels, setPanels] = useState({ regions: true, scan: true });
  const [compactPanel, setCompactPanel] = useState<Panel | null>("scan");
  const capture = useRef<HTMLCanvasElement>(null);
  const controls = useRef<RadiologyControls>(null);
  const scanToggle = useRef<HTMLButtonElement>(null);
  const regionToggle = useRef<HTMLButtonElement>(null);
  const scanOpen = desktop ? panels.scan : compactPanel === "scan";
  const regionsOpen = desktop ? panels.regions : compactPanel === "regions";
  const markers = slice?.markers.map(([id, point]) => ({ id, point, detail: catalog?.detail(id) })) ?? [];
  const position = slice?.position;
  const plane = slice?.plane ?? "axial";
  const technique = slice?.technique ?? "ct";
  const projection = technique !== "ct" && technique !== "mri";
  const imageLabel = t(projection ? "radiology.projectionImage" : "radiology.ctImage");
  const otherLanguage = language === "vi" ? "en" : "vi";
  const pinIds = new Set(slice?.pins);
  const name = t(region.label);
  const title = projection
    ? t("radiology.projectionTitle", { technique: t(techniqueLabels[technique]), name })
    : plane === "axial"
    ? t("radiology.axialTitle", { name })
    : t("radiology.planeTitle", { plane: t(planeLabels[plane]), name });

  useEffect(() => {
    const media = window.matchMedia(desktopPanelQuery);
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);

  function togglePanel(panel: Panel) {
    if (desktop) setPanels(current => ({ ...current, [panel]: !current[panel] }));
    else setCompactPanel(current => current === panel ? null : panel);
  }

  function dismissPanel(event: KeyboardEvent<HTMLElement>, panel: Panel) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    togglePanel(panel);
    (panel === "scan" ? scanToggle : regionToggle).current?.focus();
  }

  function select(id: string) {
    controls.current?.({ kind: "select", id });
  }

  function selectRegion(next: RadiologyRegion) {
    if (next.id !== region.id && controls.current?.({ kind: "region", limits: next.limits, position: 50 })) {
      setRegion(next);
    }
  }

  const positionControl = <div className="radiology-position explode-control">
    <div className="radiology-position-label">
      <label htmlFor="radiology-position">{t("radiology.slicePosition")}</label>
      <output htmlFor="radiology-position">{position === undefined ? "—" : position + "%"}</output>
    </div>
    <input id="radiology-position" type="range" min="0" max="100" step="1" value={position ?? 0} disabled={!slice}
      onChange={event => controls.current?.({ kind: "position", position: event.currentTarget.valueAsNumber })} />
    <div className="radiology-position-ends">{sliceDirections[plane].map(direction => <span key={direction}>{t(direction)}</span>)}</div>
  </div>;

  return <WorkspaceLayout className="radiology-workspace" data-regions={regionsOpen} data-scan={scanOpen}>
    <WorkspaceMenu
      navigation={<SidebarToggle ref={regionToggle} controls="radiology-tools-panel" expanded={regionsOpen}
        name={t("radiology.scanTargets")} onToggle={() => togglePanel("regions")} />}
      title={<h1 className="app-menu-title" id="radiology-study-title">{title}</h1>}
      actions={<SidebarToggle ref={scanToggle} controls="radiology-scan-panel" expanded={scanOpen}
        name={imageLabel} onToggle={() => togglePanel("scan")} />} />

    <main className="radiology-stage" aria-labelledby="radiology-study-title">
      {catalog ? <RadiologyModel catalog={catalog} capture={capture} ref={controls} onSnapshot={setSlice} positionControl={positionControl} />
        : <div className="model-focus-frame radiology-focus-frame">
          <div className="model-hud">
            {failed ? <><p className="model-status model-error" role="alert">{t("app.startup.error.title")}</p>
              <button type="button" className="alert-card-button radiology-retry" onClick={retry}>{t("app.reload")}</button></>
              : <p className="model-status" role="status">{t("app.startup.loading")}</p>}
            {positionControl}
          </div>
        </div>}
    </main>

    <aside id="radiology-tools-panel" className="radiology-panel radiology-tools-panel workspace-panel-surface" hidden={!regionsOpen}
      aria-labelledby="radiology-region-title" onKeyDown={event => dismissPanel(event, "regions")}>
      <header className="catalog-heading"><h2 id="radiology-region-title">{t("radiology.scanTargets")}</h2></header>
      <div className="catalog-tree radiology-region-list" aria-labelledby="radiology-region-title">
        <ul className="structure-tree">
          {radiologyRegions.map(option => <li key={option.id}>
            <button type="button" className="tree-row radiology-region-option" data-region={option.id}
              aria-pressed={option.id === region.id} disabled={!slice} onClick={() => selectRegion(option)}>
              <span className="tree-name">{t(option.label)}<small lang={otherLanguage}>{translateMessage(option.label, otherLanguage)}</small></span>
            </button>
          </li>)}
        </ul>
      </div>
      <header className="catalog-heading radiology-structures-heading">
        <h3 id="radiology-structures-title">{t("radiology.structures")}</h3>
        {slice && <span>{t("radiology.structureCount", { count: markers.length })}</span>}
      </header>
      <div className="catalog-tree radiology-structure-list" aria-labelledby="radiology-structures-title">
        {markers.length > 0 ? <ul className="radiology-structures">
          {markers.map(({ id, detail }, index) => {
            const name = detail?.names[language] ?? id;
            const secondary = detail?.names[otherLanguage];
            const latin = detail?.latin;
            return <li key={id}>
              <button type="button" aria-pressed={slice?.selected === id} onClick={() => select(id)}>
                <span className="radiology-structure-number" aria-hidden="true">{index + 1}</span>
                <span className="radiology-structure-names">
                  <strong>{name}</strong>
                  {secondary && secondary !== name && <span lang={otherLanguage}>{secondary}</span>}
                  {latin && latin !== name && latin !== secondary && <span className="latin-name" lang="la">{latin}</span>}
                </span>
              </button>
            </li>;
          })}
        </ul> : slice && <p className="radiology-note">{t(projection ? "radiology.noProjectionMarkers" : "radiology.noMarkers")}</p>}
      </div>
      <div className="model-credit radiology-credit">
        <span>{t("radiology.educational")}</span>
        <a href="/models/z-anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">{t("credit.summary")}</a>
      </div>
    </aside>

    <aside id="radiology-scan-panel" className="radiology-panel radiology-scan-panel workspace-panel-surface" hidden={!scanOpen}
      aria-labelledby="radiology-image-title" onKeyDown={event => dismissPanel(event, "scan")}>
      <header className="catalog-heading"><h2 id="radiology-image-title">{imageLabel}</h2></header>
      <div className="radiology-scan-area">
        <div className="radiology-scan">
          <canvas ref={capture} role="img" aria-label={imageLabel} aria-busy={!slice && !failed} onClick={event => {
            if (!slice) return;
            const box = event.currentTarget.getBoundingClientRect();
            controls.current?.({ kind: "pick", x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, height: box.height });
          }} />
          <span className="radiology-side radiology-side-right">{t(plane === "sagittal" ? "radiology.anterior" : "radiology.right")}</span>
          <span className="radiology-side radiology-side-left">{t(plane === "sagittal" ? "radiology.posterior" : "radiology.left")}</span>
          {showPins && markers.map(({ id, point: [x, y], detail }, index) => pinIds.has(id) && <button key={id} type="button" className="radiology-pin"
            style={{ left: x + "%", top: y + "%" }} aria-pressed={slice?.selected === id}
            aria-label={detail?.names[language] ?? id} title={detail?.names[language] ?? id} onClick={() => select(id)}>{index + 1}</button>)}
        </div>
      </div>
      <section className="radiology-scan-tools" aria-label={t("radiology.tools")}>
        <div className="radiology-tool radiology-scan-options">
          <SettingsOptions<ImagingTechnique> id="radiology-technique" label={t("radiology.technique")} value={technique}
            options={(Object.keys(techniqueLabels) as ImagingTechnique[]).map(value => [value, t(techniqueLabels[value])])}
            buttons buttonClassName="radiology-technique-option" disabled={!slice}
            onChange={technique => controls.current?.({ kind: "technique", technique })} />
          <SettingsOptions<SlicePlane> id="radiology-plane" label={t("radiology.plane")} value={plane}
            options={(Object.keys(planeLabels) as SlicePlane[]).map(value => [value, t(planeLabels[value])])}
            buttons disabled={!slice} onChange={plane => controls.current?.({ kind: "plane", plane })} />
        </div>
        <div className="radiology-tool radiology-tool-actions">
          <SettingsSwitch id="radiology-markers" role="switch" label={t("radiology.showNumbers")} checked={showPins}
            onChange={setShowPins} />
          <SettingsSwitch id="radiology-clip" role="switch" label={t("radiology.clip")} checked={slice?.clipped ?? true}
            disabled={!slice} onChange={clipped => controls.current?.({ kind: "tools", clipped, focused: slice?.focused ?? false })} />
          <SettingsSwitch id="radiology-focus" role="switch" label={t("radiology.focus")} checked={slice?.focused ?? false}
            disabled={!slice?.selected} onChange={focused => controls.current?.({ kind: "tools", clipped: slice?.clipped ?? false, focused })} />
        </div>
      </section>
    </aside>
  </WorkspaceLayout>;
}
