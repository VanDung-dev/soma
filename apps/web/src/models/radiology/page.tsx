import { useContext, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Catalog } from "../../shared/catalog/types";
import { useCatalog } from "../../shared/catalog/use-catalog";
import { StructureSearch } from "../../shared/catalog/structure-search";
import { useLanguage, type MessageKey } from "../../shared/i18n";
import { SidebarToggle, WorkspaceMenu } from "../../shared/ui/workspace-layout";
import { desktopPanelQuery, useWorkspacePanels } from "../../shared/ui/use-workspace-panels";
import { SettingsOptions, SettingsSwitch } from "../../shared/ui/controls";
import type { AxialSnapshot, ImagingTechnique, SlicePlane } from "../../shared/viewer/contracts";
import { ViewerRangeControl } from "../../shared/viewer/range-control";
import { ModelWorkspace } from "../shared/workspace";
import { PlasticPackContext, usePlasticModel, type usePlasticPack } from "../shared/plastic-pack";
import { RadiologyModel, type PlasticRadiologySource, type RadiologyControls } from "./model";
import { initialRadiologyRegion, radiologyRegions } from "./regions";
import "./style.css";

type Panel = "regions" | "scan";

const planeLabels: Record<SlicePlane, MessageKey> = {
  axial: "radiology.axial",
  "axial-inferior": "radiology.axialInferior",
  coronal: "radiology.coronal",
  "coronal-posterior": "radiology.coronalPosterior",
  sagittal: "radiology.sagittal",
  "sagittal-right": "radiology.sagittalRight",
};
const sideLabels: Record<SlicePlane, [MessageKey, MessageKey]> = {
  axial: ["radiology.left", "radiology.right"],
  "axial-inferior": ["radiology.right", "radiology.left"],
  coronal: ["radiology.right", "radiology.left"],
  "coronal-posterior": ["radiology.left", "radiology.right"],
  sagittal: ["radiology.anterior", "radiology.posterior"],
  "sagittal-right": ["radiology.posterior", "radiology.anterior"],
};
type PlaneGroup = { label: MessageKey; options: readonly [SlicePlane, SlicePlane] };
const planeGroups: readonly [PlaneGroup, ...PlaneGroup[]] = [
  { label: "radiology.planeAxial", options: ["axial", "axial-inferior"] },
  { label: "radiology.planeCoronal", options: ["coronal", "coronal-posterior"] },
  { label: "radiology.planeSagittal", options: ["sagittal", "sagittal-right"] },
];
const techniqueLabels: Record<ImagingTechnique, MessageKey> = {
  ct: "radiology.ct",
  mri: "radiology.mri",
  angiography: "radiology.angiography",
  radiograph: "radiology.radiograph",
  mammogram: "radiology.mammogram",
};

export function RadiologyPage() {
  const pack = useContext(PlasticPackContext);
  return pack?.enabled ? <PlasticRadiology key={pack.radiologyModel} pack={pack} /> : <DefaultRadiology />;
}

function DefaultRadiology() {
  const catalog = useCatalog("Radiology catalog initialization failed");
  return <RadiologyWorkspace {...catalog} />;
}

function PlasticRadiology({ pack }: { pack: ReturnType<typeof usePlasticPack> }) {
  const { t } = useLanguage();
  const { data, catalog, start, failed, retry } = usePlasticModel(pack.radiologyModel);
  const plastic = useMemo(() => data ? { data, start } : undefined, [data, start]);
  const selector = <SettingsOptions id="radiology-plastic-model" label={t("study.plasticPack.models")}
    value={pack.radiologyModel} options={[["male", t("radiology.plasticMale")], ["female", t("radiology.plasticFemale")]]}
    buttons hideLabel onChange={pack.setRadiologyModel} />;
  return <RadiologyWorkspace catalog={catalog} failed={failed} retry={retry} plastic={plastic} selector={selector} />;
}

function RadiologyWorkspace({ catalog, failed, retry, plastic, selector }: {
  catalog?: Catalog;
  failed: boolean;
  retry: () => void;
  plastic?: PlasticRadiologySource;
  selector?: ReactNode;
}) {
  const { language, otherLanguage, t } = useLanguage();
  const [region, setRegion] = useState(initialRadiologyRegion);
  const [slice, setSlice] = useState<AxialSnapshot>();
  const [showPins, setShowPins] = useState(true);
  const [query, setQuery] = useState("");
  const { togglePanel, isOpen, setCompactPanel } = useWorkspacePanels<Panel>("scan");
  const capture = useRef<HTMLCanvasElement>(null);
  const controls = useRef<RadiologyControls>(null);
  const scanToggle = useRef<HTMLButtonElement>(null);
  const regionToggle = useRef<HTMLButtonElement>(null);
  const scanOpen = isOpen("scan");
  const regionsOpen = isOpen("regions");
  const markers = slice?.markers.map(([id, point], index) => ({ id, point, index, detail: catalog?.detail(id) })) ?? [];
  const search = useMemo(() => query.trim() ? catalog?.searchTree(query.trim(), language) : undefined, [catalog, query, language]);
  const visibleMarkers = query.trim() ? markers.filter(({ id }) => !!search?.structures[id]) : markers;
  const position = slice?.position;
  const plane = slice?.plane ?? "axial";
  const planeGroup = planeGroups.find(group => group.options.includes(plane)) ?? planeGroups[0];
  const viewingDirection = t(planeLabels[plane]);
  const technique = slice?.technique ?? "ct";
  const projection = technique !== "ct" && technique !== "mri";
  const imageLabel = t(projection ? "radiology.projectionImage" : "radiology.ctImage");
  const pinIds = new Set(slice?.pins);
  const title = t("radiology.workspaceTitle");

  function dismissPanel(event: KeyboardEvent<HTMLElement>, panel: Panel) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    togglePanel(panel);
    (panel === "scan" ? scanToggle : regionToggle).current?.focus();
  }

  function select(id: string) {
    controls.current?.({ kind: "select", id });
  }

  function selectRegion(id: string) {
    const next = radiologyRegions.find(option => option.id === id);
    if (next && controls.current?.({ kind: "region", limits: plastic ? next.plasticLimits : next.limits, position: 50 })) {
      setRegion(next);
      setQuery("");
      if (!window.matchMedia(desktopPanelQuery).matches) {
        setCompactPanel("scan");
        scanToggle.current?.focus({ preventScroll: true });
      }
    }
  }

  const hudControls = <div className="radiology-hud-controls">
    <div id="radiology-plane" className="radiology-orientation-controls" role="group" aria-label={t("radiology.plane")}>
      <SettingsOptions<SlicePlane> id="radiology-plane-type" label={t("radiology.plane")} value={planeGroup.options[0]}
        options={planeGroups.map(({ label, options }) => [options[0], t(label)] as const)}
        buttons hideLabel disabled={!slice} onChange={plane => controls.current?.({ kind: "plane", plane })} />
      <div className="radiology-direction-control">
        <span className="radiology-current-direction">{t("radiology.viewingFrom")} {viewingDirection}</span>
        <button type="button" className="settings-option radiology-reverse-direction" disabled={!slice}
          aria-label={t("radiology.reverseDirectionLabel", { direction: viewingDirection })}
          onClick={() => controls.current?.({ kind: "plane", plane: planeGroup.options.find(option => option !== plane)! })}>
          {t("radiology.reverseDirection")}
        </button>
      </div>
    </div>
    <ViewerRangeControl id="radiology-position" className="radiology-position"
      label={t("radiology.slicePosition")} value={position} disabled={!slice}
      onChange={position => controls.current?.({ kind: "position", position })} />
  </div>;

  return <ModelWorkspace className="radiology-workspace" data-regions={regionsOpen} data-scan={scanOpen}>
    <WorkspaceMenu
      navigation={<SidebarToggle ref={regionToggle} controls="radiology-regions-panel" expanded={regionsOpen}
        name={t("radiology.scanTargets")} onToggle={() => togglePanel("regions")} />}
      title={<h1 className="app-menu-title" id="radiology-study-title" title={title}>{title}</h1>}
      actions={<>
        {selector}
        <SidebarToggle ref={scanToggle} controls="radiology-scan-panel" expanded={scanOpen}
          name={imageLabel} onToggle={() => togglePanel("scan")} />
      </>} />

    <main id="workspace" tabIndex={-1} className="radiology-stage" aria-labelledby="radiology-study-title">
      {catalog ? <RadiologyModel catalog={catalog} plastic={plastic} capture={capture} ref={controls} onSnapshot={setSlice} hudControls={hudControls} />
        : <div className="model-focus-frame radiology-focus-frame">
          <div className="model-hud">
            {failed ? <><p className="model-status model-error" role="alert">{t("app.startup.error.title")}</p>
              <button type="button" className="alert-card-button radiology-retry" onClick={retry}>{t("app.reload")}</button></>
              : <p className="model-status" role="status">{t("app.startup.loading")}</p>}
            {hudControls}
          </div>
        </div>}
    </main>

    <aside id="radiology-regions-panel" className="workspace-side-panel workspace-panel-surface radiology-regions-panel" hidden={!regionsOpen}
      aria-labelledby="radiology-structures-title" onKeyDown={event => dismissPanel(event, "regions")}>
      <div id="radiology-region" className="radiology-region-options">
        <SettingsOptions id="radiology-regions" label={t("radiology.scanTargets")} value={region.id}
          options={radiologyRegions.map(option => [option.id, t(option.label)])}
          buttons hideLabel disabled={!slice} onChange={selectRegion} />
      </div>
      <div className="catalog-heading">
        <h2 id="radiology-structures-title">{t("catalog.heading")}</h2>
        <span>{t("radiology.structureCount", { count: visibleMarkers.length })}</span>
      </div>
      <StructureSearch query={query} onChange={setQuery} disabled={!slice} empty={!!query.trim() && !visibleMarkers.length} />
      <div className="catalog-tree radiology-structure-list" aria-labelledby="radiology-structures-title">
        {visibleMarkers.length > 0 ? <ul className="radiology-structures">
          {visibleMarkers.map(({ id, detail, index }) => {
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
        </ul> : slice && !query.trim() && <p className="radiology-note">{t(projection ? "radiology.noProjectionMarkers" : "radiology.noMarkers")}</p>}
      </div>
      <div className="model-credit radiology-credit">
        <span>{t("radiology.educational")}</span>
        {!selector && <a href="/models/z-anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">{t("credit.summary")}</a>}
      </div>
    </aside>

    <aside id="radiology-scan-panel" className="workspace-side-panel workspace-panel-surface radiology-scan-panel" hidden={!scanOpen}
      aria-label={imageLabel} onKeyDown={event => dismissPanel(event, "scan")}>
      <div id="radiology-technique" className="radiology-technique-options">
        <SettingsOptions<ImagingTechnique> id="radiology-techniques" label={t("radiology.technique")} value={technique}
          options={(Object.keys(techniqueLabels) as ImagingTechnique[]).map(value => [value, t(techniqueLabels[value])])}
          buttons hideLabel disabled={!slice} onChange={technique => controls.current?.({ kind: "technique", technique })} />
      </div>
      <div className="radiology-scan-area">
        <div className="radiology-scan">
          <canvas ref={capture} role="img" aria-label={imageLabel} aria-busy={!slice && !failed} onClick={event => {
            if (!slice) return;
            const box = event.currentTarget.getBoundingClientRect();
            controls.current?.({ kind: "pick", x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, height: box.height });
          }} />
          <span className="radiology-side radiology-side-right">{t(sideLabels[plane][0])}</span>
          <span className="radiology-side radiology-side-left">{t(sideLabels[plane][1])}</span>
          {showPins && markers.map(({ id, point: [x, y], detail }, index) => pinIds.has(id) && <button key={id} type="button" className="radiology-pin"
            style={{ left: x + "%", top: y + "%" }} aria-pressed={slice?.selected === id}
            aria-label={detail?.names[language] ?? id} title={detail?.names[language] ?? id} onClick={() => select(id)}>{index + 1}</button>)}
        </div>
      </div>
      <section className="radiology-scan-tools" aria-label={t("radiology.tools")}>
        <SettingsSwitch id="radiology-markers" role="switch" label={t("radiology.showNumbers")} checked={showPins}
          onChange={setShowPins} />
        <SettingsSwitch id="radiology-clip" role="switch" label={t("radiology.clip")} checked={slice?.clipped ?? true}
          disabled={!slice} onChange={clipped => controls.current?.({ kind: "tools", clipped, focused: slice?.focused ?? false })} />
        <SettingsSwitch id="radiology-focus" role="switch" label={t("radiology.focus")} checked={slice?.focused ?? false}
          disabled={!slice?.selected} onChange={focused => controls.current?.({ kind: "tools", clipped: slice?.clipped ?? false, focused })} />
      </section>
    </aside>
  </ModelWorkspace>;
}
