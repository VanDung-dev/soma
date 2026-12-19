import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { desktopPanelQuery } from "../anatomy/layout";
import { StructureSearch } from "../catalog/structure-search";
import { useCatalog } from "../catalog/use-catalog";
import { useLanguage, type MessageKey } from "../i18n";
import { SidebarToggle, WorkspaceLayout, WorkspaceMenu } from "../pages/workspace-layout";
import { SettingsOptions, SettingsSwitch } from "../settings/controls";
import type { AxialSnapshot, ImagingTechnique, SlicePlane } from "../viewer/contracts";
import { brainSeries } from "./brain-series";
import { RadiologyModel, type RadiologyControls } from "./model";
import { radiologyRegions, radiologySeries, radiologyTargetIds, type RadiologySeries } from "./series";
import "./style.css";

type Panel = "scan" | "tools";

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
  const [series, setSeries] = useState<RadiologySeries>(brainSeries);
  const [initial, setInitial] = useState<{ plane: SlicePlane; technique: ImagingTechnique }>({ plane: "axial", technique: "ct" });
  const [query, setQuery] = useState("");
  const [expandedTargets, setExpandedTargets] = useState(false);
  const [slice, setSlice] = useState<AxialSnapshot>();
  const [desktop, setDesktop] = useState(() => globalThis.window?.matchMedia?.(desktopPanelQuery).matches ?? true);
  const [panels, setPanels] = useState({ scan: true, tools: true });
  const [compactPanel, setCompactPanel] = useState<Panel | null>("scan");
  const capture = useRef<HTMLCanvasElement>(null);
  const controls = useRef<RadiologyControls>(null);
  const scanToggle = useRef<HTMLButtonElement>(null);
  const toolsToggle = useRef<HTMLButtonElement>(null);
  const scanOpen = desktop ? panels.scan : compactPanel === "scan";
  const toolsOpen = desktop ? panels.tools : compactPanel === "tools";
  const markers = slice?.markers.map(([id, point]) => ({ id, point, detail: catalog?.detail(id) })) ?? [];
  const position = slice?.position;
  const plane = slice?.plane ?? initial.plane;
  const technique = slice?.technique ?? initial.technique;
  const projection = technique !== "ct" && technique !== "mri";
  const imageLabel = t(projection ? "radiology.projectionImage" : "radiology.ctImage");
  const otherLanguage = language === "vi" ? "en" : "vi";
  const seriesOptions = useMemo(() => catalog?.searchTargets(query, language, radiologyTargetIds.length, radiologyTargetIds)
    .items.filter(item => "id" in item) ?? [], [catalog, language, query]);
  const searching = !!query.trim();
  const regionOptions = radiologyRegions.map(region => ({
    region,
    options: radiologySeries.filter(item => item.region === region &&
      (!item.extended || expandedTargets || searching || item.targetId === series.targetId))
      .flatMap(item => seriesOptions.filter(option => option.id === item.targetId)),
  })).filter(group => group.options.length > 0);
  const visibleTargetCount = regionOptions.reduce((count, group) => count + group.options.length, 0);
  const name = catalog?.target(series.targetId)?.names[language] ?? "";
  const title = projection
    ? t("radiology.projectionTitle", { technique: t(techniqueLabels[technique]), name })
    : plane === "axial"
    ? series.title ? t(series.title) : t("radiology.axialTitle", { name })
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
    (panel === "scan" ? scanToggle : toolsToggle).current?.focus();
  }

  function select(id: string) {
    controls.current?.({ kind: "select", id });
  }

  function selectSeries(id: string) {
    const next = radiologySeries.find(item => item.targetId === id);
    if (!next || next === series) return;
    setInitial({ plane, technique });
    setSlice(undefined);
    setSeries(next);
  }

  return <WorkspaceLayout className="radiology-workspace" data-scan={scanOpen} data-tools={toolsOpen}>
    <WorkspaceMenu
      navigation={<SidebarToggle ref={scanToggle} controls="radiology-scan-panel" expanded={scanOpen}
        name={imageLabel} onToggle={() => togglePanel("scan")} />}
      title={<h1 className="app-menu-title" id="radiology-study-title">{title}</h1>}
      actions={<SidebarToggle ref={toolsToggle} controls="radiology-tools-panel" expanded={toolsOpen}
        name={t("radiology.tools")} onToggle={() => togglePanel("tools")} />} />

    <main className="radiology-stage" aria-labelledby="radiology-study-title">
      {catalog ? <RadiologyModel key={series.targetId} catalog={catalog} series={series} initial={initial} capture={capture} ref={controls} onSnapshot={setSlice} />
        : <div className="model-focus-frame radiology-focus-frame">
          <div className="model-hud">
            {failed ? <><p className="model-status model-error" role="alert">{t("app.startup.error.title")}</p>
              <button type="button" className="alert-card-button radiology-retry" onClick={retry}>{t("app.reload")}</button></>
              : <p className="model-status" role="status">{t("app.startup.loading")}</p>}
          </div>
        </div>}
    </main>

    <aside id="radiology-scan-panel" className="radiology-panel radiology-scan-panel workspace-panel-surface" hidden={!scanOpen}
      aria-labelledby="radiology-image-title" onKeyDown={event => dismissPanel(event, "scan")}>
      <header className="catalog-heading"><h2 id="radiology-image-title">{imageLabel}</h2></header>
      <div className="radiology-scan">
        <canvas key={series.targetId} ref={capture} role="img" aria-label={imageLabel} aria-busy={!slice && !failed} onClick={event => {
          if (!slice) return;
          const box = event.currentTarget.getBoundingClientRect();
          controls.current?.({ kind: "pick", x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, height: box.height });
        }} />
        <span className="radiology-side radiology-side-right">{t(plane === "sagittal" ? "radiology.anterior" : "radiology.right")}</span>
        <span className="radiology-side radiology-side-left">{t(plane === "sagittal" ? "radiology.posterior" : "radiology.left")}</span>
        {markers.map(({ id, point: [x, y], detail }, index) => <button key={id} type="button" className="radiology-pin"
          style={{ left: x + "%", top: y + "%" }} aria-pressed={slice?.selected === id}
          aria-label={detail?.names[language] ?? id} title={detail?.names[language] ?? id} onClick={() => select(id)}>{index + 1}</button>)}
      </div>
      <header className="catalog-heading radiology-structures-heading">
        <h3 id="radiology-structures-title">{t("radiology.structures")}</h3>
        {slice && <span>{t("radiology.markerCount", { count: markers.length })}</span>}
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

    <aside id="radiology-tools-panel" className="radiology-panel radiology-tools-panel workspace-panel-surface" hidden={!toolsOpen}
      aria-labelledby="radiology-tools-title" onKeyDown={event => dismissPanel(event, "tools")}>
      <header className="catalog-heading"><h2 id="radiology-tools-title">{t("radiology.tools")}</h2></header>
      <div className="radiology-tool radiology-scan-options">
        <SettingsOptions<ImagingTechnique> id="radiology-technique" label={t("radiology.technique")} value={technique}
          options={(Object.keys(techniqueLabels) as ImagingTechnique[]).map(value => [value, t(techniqueLabels[value])])}
          buttons buttonClassName="radiology-technique-option" disabled={!slice}
          onChange={technique => controls.current?.({ kind: "technique", technique })} />
        <SettingsOptions<SlicePlane> id="radiology-plane" label={t("radiology.plane")} value={plane}
          options={(Object.keys(planeLabels) as SlicePlane[]).map(value => [value, t(planeLabels[value])])}
          buttons disabled={!slice} onChange={plane => controls.current?.({ kind: "plane", plane })} />
      </div>
      <div className="radiology-position">
        <div className="radiology-position-label">
          <label htmlFor="radiology-position">{t("radiology.slicePosition")}</label>
          <output htmlFor="radiology-position">{position === undefined ? "—" : position + "%"}</output>
        </div>
        <input id="radiology-position" type="range" min="0" max="100" step="1" value={position ?? 0} disabled={!slice}
          onChange={event => controls.current?.({ kind: "position", position: event.currentTarget.valueAsNumber })} />
        <div className="radiology-position-ends">{sliceDirections[plane].map(direction => <span key={direction}>{t(direction)}</span>)}</div>
      </div>
      <div className="radiology-tool">
        <SettingsSwitch id="radiology-clip" role="switch" label={t("radiology.clip")} checked={slice?.clipped ?? false}
          disabled={!slice} onChange={clipped => controls.current?.({ kind: "tools", clipped, focused: slice?.focused ?? false })} />
      </div>
      <div className="radiology-tool">
        <SettingsSwitch id="radiology-focus" role="switch" label={t("radiology.focus")} checked={slice?.focused ?? false}
          disabled={!slice?.selected} onChange={focused => controls.current?.({ kind: "tools", clipped: slice?.clipped ?? false, focused })} />
      </div>
      <header className="catalog-heading radiology-structures-heading">
        <h3 id="radiology-series-title">{t("radiology.scanTargets")}</h3>
        <span>{visibleTargetCount}/{radiologyTargetIds.length}</span>
        <button type="button" className="settings-option radiology-series-toggle" aria-expanded={expandedTargets}
          aria-controls="radiology-series-list" disabled={!catalog} hidden={searching}
          onClick={() => setExpandedTargets(expanded => !expanded)}>
          {t(expandedTargets ? "radiology.collapseTargets" : "radiology.expandTargets")}
        </button>
      </header>
      <StructureSearch query={query} onChange={setQuery} disabled={!catalog} empty={searching && !visibleTargetCount} />
      <div id="radiology-series-list" className="catalog-tree radiology-series-list" aria-labelledby="radiology-series-title">
        <ul className="structure-tree">
          {regionOptions.map(({ region, options }) => <li key={region}>
            <h4 className="radiology-region-heading" id={region}>{t(region)}</h4>
            <ul aria-labelledby={region}>
              {options.map(option => <li key={option.id}>
                <button type="button" className="tree-row radiology-series-option"
                  aria-pressed={option.id === series.targetId} onClick={() => selectSeries(option.id)}>
                  <span className="tree-name">{option.names[language]}
                    {option.names[otherLanguage] !== option.names[language] && <small lang={otherLanguage}>{option.names[otherLanguage]}</small>}
                  </span>
                </button>
              </li>)}
            </ul>
          </li>)}
        </ul>
      </div>
    </aside>
  </WorkspaceLayout>;
}
