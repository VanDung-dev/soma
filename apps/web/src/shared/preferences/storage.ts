import { invoke, isTauri } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";

const settingsKeys = {
  language: "human-atlas-language",
  theme: "human-atlas-theme",
  fontSize: "soma-font-size",
  graphics: "human-atlas-graphics",
  shortcuts: "soma-shortcuts",
  camera: "soma-camera-device",
  pack: "soma-pack",
} as const;

type Setting = keyof typeof settingsKeys;
type Values = Partial<Record<Setting, unknown>>;
type SettingWrite = { value: string | object; status: "saving" | "retrying" | "failed" };

let desktopValues: Values | undefined;
let pendingWrite = Promise.resolve();
const desktopWrites = new Map<Setting, SettingWrite>();
const saveListeners = new Set<() => void>();

function readBrowserSetting(name: Setting): unknown {
  try {
    const value = window.localStorage.getItem(settingsKeys[name]);
    return value !== null && (name === "graphics" || name === "shortcuts" || name === "pack") ? JSON.parse(value) : value;
  } catch { return undefined; }
}

export async function loadSettings() {
  if (!isTauri()) return;
  const legacy = Object.fromEntries((Object.keys(settingsKeys) as Setting[]).flatMap(name => {
    const value = readBrowserSetting(name);
    return value == null ? [] : [[name, value]];
  }));
  const initialValues = { camera: "", shortcuts: {}, ...legacy };
  try {
    desktopValues = await invoke<Values>("load_settings", { legacy: initialValues });
  } catch (error) {
    desktopValues = initialValues;
    console.error("Could not load desktop settings", error);
  }
}

export function readSetting(name: Setting): unknown {
  return desktopValues ? desktopValues[name] : readBrowserSetting(name);
}

export function settingsSaveStatus(): "idle" | "retrying" | "failed" {
  let retrying = false;
  for (const write of desktopWrites.values()) {
    if (write.status === "failed") return "failed";
    retrying ||= write.status === "retrying";
  }
  return retrying ? "retrying" : "idle";
}

function subscribeSettingsSave(listener: () => void) {
  saveListeners.add(listener);
  return () => { saveListeners.delete(listener); };
}

export function useSettingsSaveStatus() {
  return useSyncExternalStore(subscribeSettingsSave, settingsSaveStatus, () => "idle");
}

function queueDesktopWrite(name: Setting, value: SettingWrite["value"]) {
  const previous = desktopWrites.get(name);
  const write: SettingWrite = { value, status: previous && previous.status !== "saving" ? "retrying" : "saving" };
  desktopWrites.set(name, write);
  pendingWrite = pendingWrite.then(async () => {
    if (desktopWrites.get(name) !== write) return;
    try {
      await invoke<void>("save_setting", { name, value });
      if (desktopWrites.get(name) === write) desktopWrites.delete(name);
    } catch (error) {
      if (desktopWrites.get(name) === write) {
        write.status = "failed";
        console.error("Could not save desktop setting", name, error);
      }
    } finally {
      saveListeners.forEach(listener => listener());
    }
  });
  saveListeners.forEach(listener => listener());
}

export function retrySettingsWrites() {
  for (const [name, write] of desktopWrites) {
    if (write.status === "failed") queueDesktopWrite(name, write.value);
  }
}

export function writeSetting(name: Setting, value: string | object) {
  if (desktopValues) {
    if (JSON.stringify(desktopValues[name]) === JSON.stringify(value) && desktopWrites.get(name)?.status !== "failed") return;
    desktopValues[name] = value;
    queueDesktopWrite(name, value);
    return;
  }
  try { window.localStorage.setItem(settingsKeys[name], typeof value === "string" ? value : JSON.stringify(value)); } catch {}
}
