import { createContext, useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { PlasticModel } from "../../content/content";
import { Catalog } from "../../shared/catalog";
import { getContent } from "../../shared/core";
import { preparePlasticSystem } from "../../shared/viewer/models/loader";
import type { ViewerRuntime } from "../../shared/viewer/runtime";

export function usePlasticPack() {
  const [models, setModels] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [anatomyModel, setAnatomyModel] = useState("male");
  const [radiologyModel, setRadiologyModel] = useState("male");

  useEffect(() => {
    if (!isTauri()) return;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void invoke<string[]>("plastic_pack_models").then(names => {
        if (current !== request) return;
        setModels(names);
        if (!names.length) setEnabled(false);
        setAnatomyModel(previous => names.includes(previous) ? previous : "male");
      }, () => {
        if (current !== request) return;
        setModels([]);
        setEnabled(false);
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request++;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return { models, enabled: enabled && models.length > 0, setEnabled,
    anatomyModel, setAnatomyModel, radiologyModel, setRadiologyModel };
}

export const PlasticPackContext = createContext<ReturnType<typeof usePlasticPack> | null>(null);

export function usePlasticModel(model: string, system = "") {
  const [data, setData] = useState<PlasticModel | null>();
  const [selection, setSelection] = useState<{ system: string; catalog: Catalog } | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let owned: PlasticModel | undefined;
    void Promise.all([getContent(), invoke<ArrayBuffer>("read_plastic_model", { model })]).then(([content, bytes]) => {
      if (!active) return;
      owned = new content.PlasticModel(new Uint8Array(bytes));
      setData(owned);
    }).catch(() => { if (active) setData(null); });
    return () => { active = false; owned?.free(); };
  }, [model, attempt]);

  useEffect(() => {
    if (!data) return;
    let owned: Catalog | undefined;
    try {
      owned = new Catalog(data.catalog(system));
      setSelection({ system, catalog: owned });
    } catch {
      setSelection(null);
    }
    return () => owned?.free();
  }, [data, system]);

  const catalog = selection?.system === system ? selection.catalog : undefined;
  const start = useCallback((viewer: ViewerRuntime) => {
    if (!catalog) return Promise.resolve();
    return viewer.startPrepared(catalog, async function* (signal) {
      for (const root of catalog.roots) {
        signal.throwIfAborted();
        const bytes = await invoke<ArrayBuffer>("read_plastic_system", { model, system: root.source_name });
        yield await preparePlasticSystem(bytes, signal);
      }
    });
  }, [catalog, model]);

  function retry() {
    setData(undefined);
    setSelection(undefined);
    setAttempt(previous => previous + 1);
  }
  return { data, catalog, start, failed: data === null || selection === null, retry };
}
