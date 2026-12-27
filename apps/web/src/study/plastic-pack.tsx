import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useLanguage } from "../shared/i18n";
import { LineIcon } from "../shared/ui/icons";
import { PopoverPanel } from "../shared/ui/popover-panel";
import { preparePlasticSystem } from "../shared/viewer/models/loader";
import { ViewerRuntime } from "../shared/viewer/runtime";
import { useGraphicsSettings } from "../shared/viewer/use-graphics-settings";

function usePlasticModels() {
  const [models, setModels] = useState<string[]>();
  useEffect(() => {
    if (!isTauri()) {
      setModels([]);
      return;
    }
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void invoke<string[]>("plastic_pack_models").then(
        names => { if (current === request) setModels(names); },
        () => { if (current === request) setModels([]); },
      );
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request++;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return models;
}

export function PlasticPackLink({ active }: { active: boolean }) {
  const models = usePlasticModels();
  const { t } = useLanguage();
  return models?.length ? <a href="/plastic-pack" draggable={false} aria-current={active ? "page" : undefined}
    title={t("study.plasticPack.count", { count: models.length })}>
    {t("module.plastic-pack")}
  </a> : null;
}

export function PlasticPackPage() {
  const models = usePlasticModels();
  const [model, setModel] = useState<string>();
  const { t } = useLanguage();
  const selected = model && models?.includes(model) ? model : undefined;
  return <main className="study-library-screen">
    <section className="study-library-page plastic-pack-page">
      {selected ? <PlasticPreview key={selected} model={selected} onBack={() => setModel(undefined)} /> : <>
        <header className="study-library-toolbar">
          <h1>plastic-pack</h1>
          <a className="lesson-button" href="/study">{t("study.library")}</a>
        </header>
        {!models ? <p role="status">{t("viewer.status.loading")}</p>
          : !models.length ? <p role="alert">{t("study.plasticPack.unavailable")}</p>
          : <ul className="plastic-pack-list">
            {models.map(name => <li key={name}>
              <button className="lesson-button" onClick={() => setModel(name)}>
                {name}<LineIcon name="arrow-small-right" />
              </button>
            </li>)}
          </ul>}
      </>}
    </section>
  </main>;
}

type PlasticModel = {
  model: string;
  systems: string[];
  metadata: {
    "layers.json": { model: string; objects: Record<string, unknown>[] };
    "descriptions.jsonl": Record<string, unknown>[];
    "app-annotations.json": Record<string, unknown>;
    "source-materials.json": Record<string, unknown>;
    "validation.json": Record<string, unknown>;
  };
};

function PlasticMetadata({ data, onClose }: { data: PlasticModel; onClose: () => void }) {
  const { t } = useLanguage();
  const [file, setFile] = useState<keyof PlasticModel["metadata"]>("layers.json");
  const text = file === "descriptions.jsonl"
    ? data.metadata[file].map(row => JSON.stringify(row)).join("\n")
    : JSON.stringify(data.metadata[file], null, 2);
  return <PopoverPanel id="plastic-metadata" className="plastic-metadata" title={data.model}
    closeLabel={t("study.plasticPack.closeJson")} autoOpen onClose={onClose}>
    <select className="settings-select" aria-label={t("study.plasticPack.file")} value={file}
      onChange={event => setFile(event.target.value as keyof PlasticModel["metadata"])}>
      {Object.keys(data.metadata).map(name => <option key={name}>{name}</option>)}
    </select>
    <pre key={file} tabIndex={0} aria-label={file}>{text}</pre>
  </PopoverPanel>;
}

function PlasticPreview({ model, onBack }: { model: string; onBack: () => void }) {
  const { t } = useLanguage();
  const [data, setData] = useState<PlasticModel | null>();
  const [system, setSystem] = useState("");
  const [jsonOpen, setJsonOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void invoke<PlasticModel>("read_plastic_model", { model }).then(
      result => { if (active) setData(result); },
      () => { if (active) setData(null); },
    );
    return () => { active = false; };
  }, [model]);
  return <>
    <header className="study-library-toolbar">
      <h1>{model}</h1>
      <div className="plastic-pack-actions">
        {data && <button className="lesson-button" aria-haspopup="dialog" aria-expanded={jsonOpen}
          onClick={() => setJsonOpen(true)}>JSON</button>}
        <button className="lesson-button" onClick={onBack}>{t("app.back")}</button>
      </div>
    </header>
    {data && jsonOpen && <PlasticMetadata data={data} onClose={() => setJsonOpen(false)} />}
    {data === undefined ? <p role="status">{t("viewer.status.loading")}</p>
      : !data?.systems.length ? <p role="alert">{t("study.plasticPack.unavailable")}</p>
      : <>
        {data.systems.length > 1 && <select className="settings-select" aria-label={t("study.plasticPack.system")}
          value={system} onChange={event => setSystem(event.target.value)}>
          <option value="">{t("study.plasticPack.all")}</option>
          {data.systems.map(name => <option key={name}>{name}</option>)}
        </select>}
        <SystemViewer key={system} data={data} system={system} />
      </>}
  </>;
}

function SystemViewer({ data, system }: { data: PlasticModel; system: string }) {
  const { t } = useLanguage();
  const [graphics] = useGraphicsSettings();
  const host = useRef<HTMLDivElement>(null);
  const runtime = useRef<ViewerRuntime | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    const viewer = new ViewerRuntime(host.current!, {
      viewport: () => [0, 0, 1, 1],
      onPick: () => {},
      canSelect: () => false,
      allowBoxSelection: false,
      allowSeparation: false,
      onState: state => {
        if (state.loadedSystems !== undefined) setLoaded(state.loadedSystems);
        if (state.error) setStatus("failed");
        else if (state.building === false) setStatus("ready");
      },
    });
    runtime.current = viewer;
    void viewer.startPrepared(async function* (signal) {
      for (const name of system ? [system] : data.systems) {
        signal.throwIfAborted();
        const bytes = await invoke<ArrayBuffer>("read_plastic_system", { model: data.model, system: name });
        yield await preparePlasticSystem(bytes, signal);
      }
    });
    return () => {
      viewer.dispose();
      runtime.current = null;
    };
  }, [data, system]);
  useEffect(() => { runtime.current?.setGraphics(graphics); }, [graphics]);
  return <div className="plastic-pack-view">
    <div ref={host} className="model-canvas" aria-label={data.model} aria-busy={status === "loading"} />
    {status === "loading" && <p className="model-status" role="status">
      {system || data.systems.length === 1 ? t("viewer.status.loading")
        : t("viewer.status.preparing", { loaded, total: data.systems.length })}
    </p>}
    {status === "failed" && <p className="model-status model-error" role="alert">{t("study.plasticPack.unavailable")}</p>}
  </div>;
}
