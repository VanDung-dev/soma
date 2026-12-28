import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PlasticModel } from "../../content/content";
import { useLanguage } from "../../shared/i18n";
import { PopoverPanel } from "../../shared/ui/popover-panel";
import { usePlasticModel, type usePlasticPack } from "../shared/plastic-pack";
import { ModelsWorkspace } from "./workspace";

type Description = {
  language: string;
  sections: { name: string; text: string }[];
};

function modelLabel(model: string) {
  if (model === "cross-section-of-clitoris-penis") return "Cross Section of Clitoris & Penis";
  return model.split("-").map(word => word === "of" || word === "and" ? word :
    word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function ModelCard({ model, selected, onSelect }: { model: string; selected: boolean; onSelect: () => void }) {
  const card = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<string>();

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || !active) return;
      observer.disconnect();
      void invoke<ArrayBuffer>("read_plastic_preview", { model }).then(bytes => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        setPreview(url);
      }, () => { if (active) setPreview(undefined); });
    }, { rootMargin: "200px" });
    observer.observe(card.current!);
    return () => {
      active = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [model]);

  return <button ref={card} className="plastic-model-card" aria-pressed={selected} onClick={onSelect}>
    {preview && <img src={preview} alt="" onError={() => setPreview(undefined)} />}
    <span lang="en">{modelLabel(model)}</span>
  </button>;
}

function ModelPicker({ pack }: { pack: ReturnType<typeof usePlasticPack> }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = t("study.plasticPack.models");
  const select = (model: string) => {
    setOpen(false);
    trigger.current?.focus();
    pack.setAnatomyModel(model);
  };

  return <>
    <button ref={trigger} className="settings-option plastic-model" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)}>{title}</button>
    {open && <PopoverPanel id="plastic-model-picker" className="plastic-model-picker" title={title}
      closeLabel={t("study.plasticPack.closeModels")} autoOpen onClose={() => setOpen(false)}>
      <div className="plastic-model-options">
        <button aria-pressed={pack.anatomyModel === "female"} onClick={() => select("female")}>
          {t("radiology.plasticFemale")}
        </button>
        <button aria-pressed={pack.anatomyModel === "male"} onClick={() => select("male")}>
          {t("radiology.plasticMale")}
        </button>
      </div>
      <div className="plastic-model-grid" role="group" aria-label={t("study.plasticPack.detailed")}>
        {pack.models.filter(name => name !== "female" && name !== "male").map(name =>
          <ModelCard key={name} model={name} selected={pack.anatomyModel === name} onSelect={() => select(name)} />)}
      </div>
    </PopoverPanel>}
  </>;
}

function PlasticMetadata({ model, data, onClose }: { model: string; data: PlasticModel; onClose: () => void }) {
  const { t } = useLanguage();
  const [file, setFile] = useState("layers.json");
  const text = useMemo(() => data.metadata_text(file), [data, file]);
  return <PopoverPanel id="plastic-metadata" className="plastic-metadata" title={model}
    closeLabel={t("study.plasticPack.closeJson")} autoOpen onClose={onClose}>
    <select className="settings-select" aria-label={t("study.plasticPack.file")} value={file}
      onChange={event => setFile(event.target.value)}>
      {data.files().map(name => <option key={name}>{name}</option>)}
    </select>
    <pre key={file} tabIndex={0} aria-label={file}>{text}</pre>
  </PopoverPanel>;
}

export function PlasticAnatomy({ pack }: { pack: ReturnType<typeof usePlasticPack> }) {
  const { t, language } = useLanguage();
  const model = pack.anatomyModel;
  const [system, setSystem] = useState("");
  const [jsonOpen, setJsonOpen] = useState(false);
  const { data, catalog, start, failed, retry } = usePlasticModel(model, system);
  const flatRoot = data?.flat_root();
  const systems = useMemo(() => data?.systems() ?? [], [data]);
  const viewerSource = useMemo(() => {
    if (!data) return;
    const key = `soma-plastic-visibility:${model}:${system}`;
    return {
      title: model === "female" ? t("radiology.plasticFemale")
        : model === "male" ? t("radiology.plasticMale") : modelLabel(model),
      start,
      loadHidden: async () => data.hidden_ids(localStorage.getItem(key) ?? "") ?? null,
      saveHidden: async (ids: string[]) => { localStorage.setItem(key, data.visibility_text(ids)); },
    };
  }, [data, model, start, system, t]);

  const selector = <ModelPicker pack={pack} />;
  if (!data || !catalog || !viewerSource) return <main className="startup">
    {selector}
    {failed ? <><p role="alert">{t("study.plasticPack.unavailable")}</p>
      <button onClick={retry}>{t("app.reload")}</button></>
      : <p role="status">{t("viewer.status.loading")}</p>}
  </main>;
  return <>
    <ModelsWorkspace key={system} catalog={catalog} source={{
      ...viewerSource,
      flatRoot: flatRoot ? catalog.target(flatRoot) : undefined,
      menuActions: <>
        {selector}
        <button className="settings-option" aria-haspopup="dialog" aria-expanded={jsonOpen}
          onClick={() => setJsonOpen(true)}>JSON</button>
      </>,
      catalogControls: systems.length > 1 && <select className="settings-select plastic-system"
        aria-label={t("study.plasticPack.system")} value={system} onChange={event => setSystem(event.target.value)}>
        <option value="">{t("study.plasticPack.all")}</option>
        {systems.map(name => <option key={name}>{name}</option>)}
      </select>,
      information: (part, target) => {
        const id = part?.source_id ?? target?.id;
        const description: Description | undefined = id ? data.description(id) : undefined;
        if (description) return <article className="plastic-description information-details" lang={description.language} key={id}>
          {description.sections.map((section, index) => <section key={index}>
            <h3>{section.name}</h3>
            <p>{section.text}</p>
          </section>)}
        </article>;
        if (part) return null;
        if (target) return <div className="information-details">
          <p>{target.count} {t(language === "en" && target.count === 1 ? "tree.structureCount.one" : "tree.structureCount.other")}</p>
        </div>;
        return <div className="information-details">
          {catalog.roots.map(root => <p key={root.id}>{root.source_name}</p>)}
        </div>;
      },
    }} />
    {jsonOpen && <PlasticMetadata model={model} data={data} onClose={() => setJsonOpen(false)} />}
  </>;
}
