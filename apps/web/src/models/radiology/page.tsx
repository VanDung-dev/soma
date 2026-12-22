import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useCatalog } from "../../shared/catalog/use-catalog";
import { StructureSearch } from "../../shared/catalog/structure-search";
import { useLanguage, type MessageKey } from "../../shared/i18n";
import { SidebarToggle, WorkspaceMenu } from "../../shared/ui/workspace-layout";
import { useWorkspacePanels } from "../../shared/ui/use-workspace-panels";
import { SettingsSwitch } from "../../shared/ui/controls";
import type { AxialSnapshot, ImagingTechnique, SlicePlane } from "../../shared/viewer/contracts";
import { ViewerRangeControl } from "../../shared/viewer/range-control";
import { ModelWorkspace } from "../shared/workspace";
import { RadiologyModel, type RadiologyControls } from "./model";
import { initialRadiologyRegion, radiologyRegions, type RadiologyRegion } from "./regions";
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
const planeGroups: { label: MessageKey; options: readonly [SlicePlane, SlicePlane] }[] = [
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

function TitleSelect<T extends string>({ id, className = "", label, value, options, disabled, onChange }: {
  id: string; className?: string; label: string; value: T; options: readonly (readonly [T, string])[];
  disabled: boolean; onChange: (value: T) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState({ left: 0, top: 0, width: 0, maxHeight: 0 });
  const selected = options.findIndex(([option]) => option === value);

  function show() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || disabled) return;
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - 16);
    const height = Math.min(options.length * 34 + 12, 320);
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const down = below >= height || below >= above;
    const maxHeight = Math.max(34, Math.min(height, down ? below : above));
    setPlacement({
      left: Math.max(8, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 8)),
      top: down ? rect.bottom + 4 : rect.top - maxHeight - 4,
      width, maxHeight,
    });
    setActive(Math.max(0, selected));
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    setOpen(false);
    trigger.current?.focus();
    if (option[0] !== value) onChange(option[0]);
  }

  useLayoutEffect(() => {
    if (open) menu.current?.focus();
  }, [open]);
  useLayoutEffect(() => {
    const list = menu.current;
    const item = list?.children[active] as HTMLElement | undefined;
    if (!list || !item) return;
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
  }, [active, open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!trigger.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const resize = () => setOpen(false);
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  const selectedText = options[selected]?.[1] ?? value;
  return <span className={`radiology-title-select ${className}`.trim()}>
    {options.map(([option, text]) => <span key={option} aria-hidden="true">{text}</span>)}
    <button ref={trigger} id={id} type="button" data-value={value} aria-label={`${label}: ${selectedText}`} aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? `${id}-menu` : undefined} disabled={disabled}
      onClick={() => open ? setOpen(false) : show()}
      onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); show(); }
      }}><span className="radiology-title-select-label">{selectedText}</span></button>
    {open && createPortal(<div ref={menu} id={`${id}-menu`} className="radiology-title-menu" role="listbox"
      aria-label={label} tabIndex={-1} aria-activedescendant={`${id}-option-${active}`} style={placement}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
          event.preventDefault();
          setActive(index => event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault(); choose(active);
        } else if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
          setOpen(false); trigger.current?.focus();
        }
      }}>
      {options.map(([option, text], index) => <button key={option} id={`${id}-option-${index}`} type="button"
        role="option" aria-selected={index === selected} tabIndex={-1} data-value={option} data-active={index === active}
        onPointerMove={() => setActive(index)} onClick={() => choose(index)}>{text}</button>)}
    </div>, document.body)}
  </span>;
}

export function RadiologyPage() {
  const { language, t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Radiology catalog initialization failed");
  const [region, setRegion] = useState(initialRadiologyRegion);
  const [slice, setSlice] = useState<AxialSnapshot>();
  const [showPins, setShowPins] = useState(true);
  const [query, setQuery] = useState("");
  const { togglePanel, isOpen } = useWorkspacePanels<Panel>("scan");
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
      setQuery("");
    }
  }

  const positionControl = <ViewerRangeControl id="radiology-position" className="radiology-position"
    label={t("radiology.slicePosition")} value={position} disabled={!slice}
    onChange={position => controls.current?.({ kind: "position", position })} />;

  const scanTools = (
    <section className="radiology-scan-tools" hidden={!scanOpen} onKeyDown={event => dismissPanel(event, "scan")} aria-label={t("radiology.tools")}>
      <div className="radiology-tool radiology-tool-actions">
        <SettingsSwitch id="radiology-markers" role="switch" label={t("radiology.showNumbers")} checked={showPins}
          onChange={setShowPins} />
        <SettingsSwitch id="radiology-clip" role="switch" label={t("radiology.clip")} checked={slice?.clipped ?? true}
          disabled={!slice} onChange={clipped => controls.current?.({ kind: "tools", clipped, focused: slice?.focused ?? false })} />
        <SettingsSwitch id="radiology-focus" role="switch" label={t("radiology.focus")} checked={slice?.focused ?? false}
          disabled={!slice?.selected} onChange={focused => controls.current?.({ kind: "tools", clipped: slice?.clipped ?? false, focused })} />
      </div>
    </section>
  );

  const hudControls = <div className="radiology-hud-controls">
    {scanTools}
    {positionControl}
  </div>;

  return <ModelWorkspace className="radiology-workspace" data-regions={regionsOpen} data-scan={scanOpen}>
    <WorkspaceMenu
      navigation={<SidebarToggle ref={regionToggle} controls="radiology-regions-panel" expanded={regionsOpen}
        name={t("catalog.heading")} onToggle={() => togglePanel("regions")} />}
      title={<h1 className="app-menu-title" id="radiology-study-title" aria-label={title}>
        <span className="radiology-tool radiology-scan-options">
          <TitleSelect id="radiology-technique" label={t("radiology.technique")} value={technique}
            options={(Object.keys(techniqueLabels) as ImagingTechnique[]).map(value => [value, t(techniqueLabels[value])])}
            disabled={!slice} onChange={technique => controls.current?.({ kind: "technique", technique })} />
          <span aria-hidden="true">·</span>
          <TitleSelect id="radiology-plane" label={t("radiology.plane")} value={plane}
            options={planeGroups.flatMap(group => group.options.map(value => [value, `${t(group.label)} · ${t(planeLabels[value])}`] as const))}
            disabled={!slice} onChange={plane => controls.current?.({ kind: "plane", plane })} />
          <span aria-hidden="true">·</span>
          <TitleSelect id="radiology-region" className="radiology-region-select" label={t("radiology.scanTargets")} value={region.id}
            options={radiologyRegions.map(option => [option.id, t(option.label)])} disabled={!slice} onChange={id => {
              const next = radiologyRegions.find(option => option.id === id);
              if (next) selectRegion(next);
            }} />
        </span>
      </h1>}
      actions={<SidebarToggle ref={scanToggle} controls="radiology-scan-panel" expanded={scanOpen}
        name={imageLabel} onToggle={() => togglePanel("scan")} />} />

    <main id="workspace" tabIndex={-1} className="radiology-stage" aria-labelledby="radiology-study-title">
      {catalog ? <RadiologyModel catalog={catalog} capture={capture} ref={controls} onSnapshot={setSlice} hudControls={hudControls} />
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
        <a href="/models/z-anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">{t("credit.summary")}</a>
      </div>
    </aside>

    <aside id="radiology-scan-panel" className="workspace-side-panel workspace-panel-surface radiology-scan-panel" hidden={!scanOpen}
      aria-label={imageLabel} onKeyDown={event => dismissPanel(event, "scan")}>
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
    </aside>
  </ModelWorkspace>;
}
