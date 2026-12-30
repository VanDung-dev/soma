import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type { PlasticModel } from "../../content/content";
import { Catalog } from "../../shared/catalog";
import { getContent } from "../../shared/core";
import type { MessageKey } from "../../shared/i18n";
import { readSetting, writeSetting } from "../../shared/preferences/storage";
import { preparePlasticSystem } from "../../shared/viewer/models/loader";
import type { ViewerRuntime } from "../../shared/viewer/runtime";

type PackSettings = { anatomyModel: string; enabled: boolean; radiologyModel: string };

type PackOffer = {
  available: { id: string; bytes: number } | null;
  installed: { id: string; expiresAt: number | null } | null;
};
type PackDownload = { percent: number } | { error: string };

const packErrors: Partial<Record<string, MessageKey>> = {
  "Pack is locked": "module.packLocked",
  "Pack access is required": "module.packAccess",
};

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

  const [offer, setOffer] = useState<PackOffer | null>();
  const [download, setDownload] = useState<PackDownload>();
  const reading = useRef(0);
  const checking = useRef(0);

  const read = useCallback(async () => {
    const current = ++reading.current;
    try {
      const names = await invoke<string[]>("pack_models");
      if (current !== reading.current) return;
      setModels(names);
      setError(undefined);
      if (names.length) setSettings(previous => names.includes(previous.anatomyModel) ? previous : { ...previous, anatomyModel: "male" });
    } catch (reason) {
      if (current !== reading.current) return;
      console.error("Could not read the model pack", reason);
      setModels([]);
      setError(packErrors[String(reason)] ?? "module.packInvalid");
    }
  }, []);

  const check = useCallback(async () => {
    if (!import.meta.env.DEV) return;
    const current = ++checking.current;
    const next = await invoke<PackOffer | null>("check_pack").catch(reason => {
      console.error("Could not check for a model pack", reason);
      return undefined;
    });
    if (current !== checking.current) return;
    if (next !== undefined) setOffer(next);
    await read();
  }, [read]);

  useEffect(() => {
    if (!isTauri()) return;
    const refresh = () => {
      void read();
      void check();
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      reading.current++;
      checking.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [read, check]);

  const startDownload = useCallback(async (release: string) => {
    setDownload({ percent: 0 });
    const onProgress = new Channel<number>(percent => setDownload(previous => previous && "percent" in previous ? { percent } : previous));
    try {
      const finished = await invoke<boolean>("download_pack", { release, onProgress });
      setDownload(undefined);
      if (finished) change({ enabled: true });
    } catch (reason) {
      console.error("Could not download the model pack", reason);
      setDownload({ error: String(reason) });
    }
    await check();
  }, [change, check]);

  useEffect(() => { if (isTauri()) writeSetting("pack", settings); }, [settings]);

  return { ...settings, models: models ?? [], error, change, offer, download, check, startDownload, enabled: settings.enabled && models?.length !== 0 };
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
