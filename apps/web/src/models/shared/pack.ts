import { createContext, useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { PlasticModel } from "../../content/content";
import { Catalog } from "../../shared/catalog";
import { getContent } from "../../shared/core";
import type { MessageKey } from "../../shared/i18n";
import { readSetting, writeSetting } from "../../shared/preferences/storage";
import { preparePlasticSystem } from "../../shared/viewer/models/loader";
import type { ViewerRuntime } from "../../shared/viewer/runtime";

type PackSettings = { anatomyModel: string; enabled: boolean; radiologyModel: string };

function savedPack(): PackSettings {
  const saved = (isTauri() ? readSetting("pack") : undefined) as Partial<Record<keyof PackSettings, unknown>> | null | undefined;
  return {
    anatomyModel: typeof saved?.anatomyModel === "string" ? saved.anatomyModel : "male",
    enabled: saved?.enabled === true,
    radiologyModel: saved?.radiologyModel === "female" ? "female" : "male",
  };
}

export function usePack() {
  const [models, setModels] = useState<string[]>();
  const [error, setError] = useState<MessageKey>();
  const [settings, setSettings] = useState(savedPack);
  const change = useCallback((patch: Partial<PackSettings>) => setSettings(previous => ({ ...previous, ...patch })), []);

  useEffect(() => {
    if (!isTauri()) return;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void invoke<string[]>("pack_models").then(names => {
        if (current !== request) return;
        setModels(names);
        setError(undefined);
        if (names.length) setSettings(previous => names.includes(previous.anatomyModel) ? previous : { ...previous, anatomyModel: "male" });
      }, reason => {
        if (current !== request) return;
        console.error("Could not read the model pack", reason);
        setModels([]);
        setError(reason === "Pack is locked" ? "module.packLocked" : "module.packInvalid");
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request++;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => { if (isTauri()) writeSetting("pack", settings); }, [settings]);

  return { ...settings, models: models ?? [], error, change, enabled: settings.enabled && models?.length !== 0 };
}

export const PackContext = createContext<ReturnType<typeof usePack> | null>(null);

export function usePlasticModel(model: string) {
  const [data, setData] = useState<PlasticModel | null>();
  const [catalog, setCatalog] = useState<Catalog | null>();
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
      owned = new Catalog(data.catalog(""));
      setCatalog(owned);
    } catch {
      setCatalog(null);
    }
    return () => owned?.free();
  }, [data]);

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
    setCatalog(undefined);
    setAttempt(previous => previous + 1);
  }
  return { data, catalog: catalog ?? undefined, start, failed: data === null || catalog === null, retry };
}
