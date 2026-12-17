import { useLayoutEffect, useRef, useState } from "react";
import { useCatalog } from "../catalog/use-catalog";
import { useLanguage } from "../i18n";
import { LineIcon } from "../icons";
import { WorkspaceMenu } from "../pages/workspace-layout";
import type { AxialSnapshot } from "../viewer/contracts";
import { RadiologyModel, type RadiologyControls } from "./model";
import { brainSeries } from "./brain-series";
import "./style.css";

export function RadiologyPage() {
  const { t } = useLanguage();
  const [opened, setOpened] = useState(false);
  const hasOpened = useRef(false);
  const card = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!opened && hasOpened.current) card.current?.focus();
  }, [opened]);

  if (opened) return <BrainViewer onClose={() => setOpened(false)} />;

  return <main className="radiology-page" aria-labelledby="radiology-title">
    <div className="radiology-content radiology-library">
      <h1 id="radiology-title">{t("module.radiology")}</h1>
      <button type="button" className="radiology-card workspace-panel-surface" ref={card} onClick={() => {
        hasOpened.current = true;
        setOpened(true);
      }}>
        <span className="radiology-card-art"><LineIcon name="camera" size={24} /></span>
        <span className="radiology-card-copy">
          <strong>{t(brainSeries.title)}</strong>
          <LineIcon name="arrow-small-right" size={18} />
        </span>
      </button>
    </div>
  </main>;
}

function BrainViewer({ onClose }: { onClose: () => void }) {
  const { language, t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Radiology catalog initialization failed");
  const [slice, setSlice] = useState<AxialSnapshot>();
  const heading = useRef<HTMLHeadingElement>(null);
  const capture = useRef<HTMLCanvasElement>(null);
  const controls = useRef<RadiologyControls>(null);
  const position = slice?.position;
  const markers = slice?.markers ?? [];

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  function label(id: string) {
    return catalog?.detail(id)?.names[language] ?? id;
  }

  function select(id: string) {
    controls.current?.({ kind: "select", id });
  }

  return <main className="radiology-page" aria-labelledby="radiology-study-title">
    <div className="radiology-content radiology-study">
      <WorkspaceMenu layout="inline" navigation={<button type="button" className="controls-info radiology-back" onClick={onClose}
        aria-label={t("radiology.backToLibrary")} title={t("radiology.backToLibrary")}><LineIcon name="arrow-small-left" size={18} /></button>}
        title={<h1 className="app-menu-title" id="radiology-study-title" ref={heading} tabIndex={-1}>{t(brainSeries.title)}</h1>}
        actions={null} />
      <section className="radiology-panel radiology-position workspace-panel-surface">
        <div className="radiology-position-label">
          <label htmlFor="radiology-position">{t("radiology.slicePosition")}</label>
          <output htmlFor="radiology-position">{position === undefined ? "—" : position + "%"}</output>
        </div>
        <input id="radiology-position" type="range" min="0" max="100" step="1" value={position ?? 0} disabled={!slice}
          onChange={event => controls.current?.({ kind: "position", position: event.currentTarget.valueAsNumber })} />
        <div className="radiology-position-ends"><span>{t("radiology.superior")}</span><span>{t("radiology.inferior")}</span></div>
      </section>
      <div className="radiology-comparison">
        <section className="radiology-panel workspace-panel-surface" aria-labelledby="radiology-image-title">
          <h2 id="radiology-image-title">{t("radiology.ctImage")}</h2>
          <div className="radiology-scan">
            <canvas ref={capture} role="img" aria-label={t("radiology.ctImage")} aria-busy={!slice && !failed} onClick={event => {
              if (!slice) return;
              const box = event.currentTarget.getBoundingClientRect();
              controls.current?.({ kind: "pick", x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, height: box.height });
            }} />
            <span className="radiology-side radiology-side-right">{t("radiology.right")}</span>
            <span className="radiology-side radiology-side-left">{t("radiology.left")}</span>
            {markers.map(([id, [x, y]], index) => <button key={id} type="button" className="radiology-pin"
              style={{ left: x + "%", top: y + "%" }} aria-pressed={slice?.selected === id}
              aria-label={label(id)} title={label(id)} onClick={() => select(id)}>{index + 1}</button>)}
          </div>
        </section>
        <section className="radiology-panel workspace-panel-surface" aria-labelledby="radiology-model-title">
          <h2 id="radiology-model-title">{t("radiology.model")}</h2>
          {catalog ? <RadiologyModel catalog={catalog} capture={capture} ref={controls} onSnapshot={setSlice} />
            : <div className="radiology-model-stage radiology-stage-message" aria-busy={!failed}>
              {failed ? <><p role="alert">{t("app.startup.error.title")}</p><button type="button" className="alert-card-button" onClick={retry}>{t("app.reload")}</button></>
                : <p role="status">{t("app.startup.loading")}</p>}
            </div>}
          {markers.length > 0 && <ul className="radiology-structures" aria-label={t("radiology.structures")}>
            {markers.map(([id], index) => <li key={id}>
              <button type="button" aria-pressed={slice?.selected === id} onClick={() => select(id)}>
                <span aria-hidden="true">{index + 1}</span>{label(id)}
              </button>
            </li>)}
          </ul>}
        </section>
      </div>
      <p className="radiology-credit"><span>{t("radiology.educational")}</span>
        <a href="/models/z-anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer">{t("credit.summary")}</a>
      </p>
    </div>
  </main>;
}
