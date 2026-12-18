import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { desktopPanelQuery } from "../anatomy/layout";
import { StructureSearch } from "../catalog/structure-search";
import { useCatalog } from "../catalog/use-catalog";
import { useLanguage } from "../i18n";
import { SidebarToggle, WorkspaceLayout, WorkspaceMenu } from "../pages/workspace-layout";
import { SettingsSwitch } from "../settings/controls";
import type { AxialSnapshot } from "../viewer/contracts";
import { brainSeries } from "./brain-series";
import { RadiologyModel, type RadiologyControls } from "./model";
import { radiologySeries, radiologyTargetIds, type RadiologySeries } from "./series";
import "./style.css";

type Panel = "scan" | "tools";

export function RadiologyPage() {
  const { language, t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Radiology catalog initialization failed");
  const [series, setSeries] = useState<RadiologySeries>(brainSeries);
  const [query, setQuery] = useState("");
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
  const otherLanguage = language === "vi" ? "en" : "vi";
  const seriesOptions = useMemo(() => catalog?.searchTargets(query, language, radiologyTargetIds.length, radiologyTargetIds)
    .items.filter(item => "id" in item) ?? [], [catalog, language, query]);
  const title = series.title ? t(series.title) : t("radiology.axialTitle", {
    name: catalog?.target(series.targetId)?.names[language] ?? "",
  });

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
    setSlice(undefined);
    setSeries(next);
  }

  return <WorkspaceLayout className="radiology-workspace" data-scan={scanOpen} data-tools={toolsOpen}>
    <WorkspaceMenu
      navigation={<SidebarToggle ref={scanToggle} controls="radiology-scan-panel" expanded={scanOpen}
        name={t("radiology.ctImage")} onToggle={() => togglePanel("scan")} />}
      title={<h1 className="app-menu-title" id="radiology-study-title">{title}</h1>}
      actions={<SidebarToggle ref={toolsToggle} controls="radiology-tools-panel" expanded={toolsOpen}
        name={t("radiology.tools")} onToggle={() => togglePanel("tools")} />} />

    <main className="radiology-stage" aria-labelledby="radiology-study-title">
      {catalog ? <RadiologyModel key={series.targetId} catalog={catalog} series={series} capture={capture} ref={controls} onSnapshot={setSlice} />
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
      <header className="catalog-heading"><h2 id="radiology-image-title">{t("radiology.ctImage")}</h2></header>
      <div className="radiology-scan">
        <canvas key={series.targetId} ref={capture} role="img" aria-label={t("radiology.ctImage")} aria-busy={!slice && !failed} onClick={event => {
          if (!slice) return;
          const box = event.currentTarget.getBoundingClientRect();
          controls.current?.({ kind: "pick", x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, height: box.height });
        }} />
        <span className="radiology-side radiology-side-right">{t("radiology.right")}</span>
        <span className="radiology-side radiology-side-left">{t("radiology.left")}</span>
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
        </ul> : slice && <p className="radiology-note">{t("radiology.noMarkers")}</p>}
      </div>
      <div className="model-credit radiology-credit">
        <span>{t("radiology.educational")}</span>
        <a href="/models/z-anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">{t("credit.summary")}</a>
      </div>
    </aside>

    <aside id="radiology-tools-panel" className="radiology-panel radiology-tools-panel workspace-panel-surface" hidden={!toolsOpen}
      aria-labelledby="radiology-tools-title" onKeyDown={event => dismissPanel(event, "tools")}>
      <header className="catalog-heading"><h2 id="radiology-tools-title">{t("radiology.tools")}</h2></header>
      <div className="radiology-position">
        <div className="radiology-position-label">
          <label htmlFor="radiology-position">{t("radiology.slicePosition")}</label>
          <output htmlFor="radiology-position">{position === undefined ? "—" : position + "%"}</output>
        </div>
        <input id="radiology-position" type="range" min="0" max="100" step="1" value={position ?? 0} disabled={!slice}
          onChange={event => controls.current?.({ kind: "position", position: event.currentTarget.valueAsNumber })} />
        <div className="radiology-position-ends"><span>{t("radiology.superior")}</span><span>{t("radiology.inferior")}</span></div>
      </div>
      <div className="radiology-tool">
        <SettingsSwitch id="radiology-clip" role="switch" label={t("radiology.clip")} checked={slice?.clipped ?? false}
          disabled={!slice} onChange={clipped => controls.current?.({ kind: "tools", clipped, focused: slice?.focused ?? false })} />
        <p>{t("radiology.clipHint")}</p>
      </div>
      <div className="radiology-tool">
        <SettingsSwitch id="radiology-focus" role="switch" label={t("radiology.focus")} checked={slice?.focused ?? false}
          disabled={!slice?.selected} onChange={focused => controls.current?.({ kind: "tools", clipped: slice?.clipped ?? false, focused })} />
        <p>{t(slice?.selected ? "radiology.focusHint" : "radiology.focusUnavailable")}</p>
      </div>
      <header className="catalog-heading radiology-structures-heading">
        <h3 id="radiology-series-title">{t("radiology.scanTargets")}</h3>
        <span>{seriesOptions.length}/{radiologyTargetIds.length}</span>
      </header>
      <StructureSearch query={query} onChange={setQuery} disabled={!catalog} empty={!!query.trim() && seriesOptions.length === 0} />
      <div className="catalog-tree radiology-series-list" aria-labelledby="radiology-series-title">
        <ul className="structure-tree">
          {seriesOptions.map(option => <li key={option.id}>
            <button type="button" className="tree-row radiology-series-option"
              aria-pressed={option.id === series.targetId} onClick={() => selectSeries(option.id)}>
              <span className="tree-name">{option.names[language]}
                {option.names[otherLanguage] !== option.names[language] && <small lang={otherLanguage}>{option.names[otherLanguage]}</small>}
              </span>
            </button>
          </li>)}
        </ul>
      </div>
    </aside>
  </WorkspaceLayout>;
}
