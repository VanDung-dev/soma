import { Channel, invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../i18n";
import { AlertCard } from "../pages/alert-card";
import { SettingsOptions, SettingsSwitch } from "./controls";

type UpdatePreferences = { includePrerelease: boolean; checkOnStartup: boolean };
type UpdateSettings = UpdatePreferences & { currentVersion: string; supported: boolean };
type CheckResult = { status: "noRelease" | "current" } | { status: "ahead"; version: string }
  | { status: "available"; version: string; notes: string | null };
type InstallActivity = "downloading" | "confirming" | "installing";
type UpdateError = "loadError" | "saveError" | "checkError";

export function useDesktopUpdates(desktop: boolean) {
  const [settings, setSettings] = useState<UpdateSettings>();
  const [result, setResult] = useState<CheckResult>();
  const [activity, setActivity] = useState<"loading" | "checking">();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<UpdateError>();

  async function load(onStartup = false) {
    setError(undefined);
    setActivity("loading");
    let loaded: UpdateSettings;
    try {
      loaded = await invoke<UpdateSettings>("get_update_settings");
      setSettings(loaded);
    } catch {
      setError("loadError");
      setActivity(undefined);
      return;
    }
    if (onStartup && loaded.checkOnStartup) await check(true);
    else setActivity(undefined);
  }

  useEffect(() => {
    if (desktop) void load(true);
  }, [desktop]);

  async function setPreferences(changes: Partial<UpdatePreferences>) {
    if (!settings) return;
    setError(undefined);
    setSaving(true);
    try {
      const preferences = await invoke<UpdatePreferences>("set_update_preferences", changes);
      setSettings({ ...settings, ...preferences });
      if (settings.includePrerelease !== preferences.includePrerelease) setResult(undefined);
    } catch {
      setError("saveError");
    } finally {
      setSaving(false);
    }
  }

  async function check(onStartup = false) {
    setError(undefined);
    setActivity("checking");
    try {
      setResult((await invoke<CheckResult | null>("check_for_update", { onStartup })) ?? undefined);
    } catch {
      setResult(undefined);
      setError("checkError");
    } finally {
      setActivity(undefined);
    }
  }

  return { settings, result, activity, saving, error, load, check, setPreferences };
}

export function UpdateControls({ updates, confirmInstall }: {
  updates: ReturnType<typeof useDesktopUpdates>;
  confirmInstall: () => Promise<boolean>;
}) {
  const { t } = useLanguage();
  const { settings, result, saving, error, load, check, setPreferences } = updates;
  const [installActivity, setInstallActivity] = useState<InstallActivity>();
  const [installFailed, setInstallFailed] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [showCheckDialog, setShowCheckDialog] = useState(false);
  const checkButton = useRef<HTMLButtonElement>(null);
  const active = useRef(false);
  const activity = installActivity ?? updates.activity ?? (saving ? "saving" : undefined);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function install(version: string) {
    setInstallFailed(false);
    setProgress(undefined);
    setInstallActivity("downloading");
    try {
      const onProgress = new Channel<number>(setProgress);
      await invoke("download_update", { version, onProgress });
      if (!active.current) return;
      setInstallActivity("confirming");
      if (!await confirmInstall() || !active.current) return;
      setInstallActivity("installing");
      await invoke("install_update", { version });
    } catch {
      setInstallFailed(true);
    } finally {
      setInstallActivity(undefined);
    }
  }

  function closeCheckDialog() {
    setShowCheckDialog(false);
    requestAnimationFrame(() => checkButton.current?.focus({ preventScroll: true }));
  }

  const checking = updates.activity === "checking";
  const available = result?.status === "available" ? result : undefined;
  const checkMessage = checking ? t("settings.updates.checking")
    : error === "checkError" ? t("settings.updates.checkError")
    : result && "version" in result ? t(`settings.updates.${result.status}`, { version: result.version })
    : t("settings.updates.current");
  const message = activity === "downloading" && progress !== undefined
    ? t("settings.updates.progress", { progress })
    : activity && !checking ? t(`settings.updates.${activity}`)
    : installFailed ? t("settings.updates.installError")
    : error && error !== "checkError" ? t(`settings.updates.${error}`) : "";

  return <>
    {settings && <>
      <div className="settings-row">
        <span className="graphics-options-label">{t("settings.updates.version")}</span>
        <span>{settings.currentVersion}</span>
      </div>
      <SettingsOptions id="settings-update-channel" label={t("settings.updates.channel")} buttons
        value={settings.includePrerelease ? "preview" : "stable"} disabled={!!activity}
        options={[["stable", t("settings.updates.release")], ["preview", t("settings.updates.prerelease")]]}
        onChange={channel => {
          setInstallFailed(false);
          void setPreferences({ includePrerelease: channel === "preview" });
        }} />
      <SettingsSwitch id="settings-update-on-startup" label={t("settings.updates.onStartup")} checked={settings.checkOnStartup}
        disabled={saving || !!installActivity} onChange={checkOnStartup => { void setPreferences({ checkOnStartup }); }} />
      <div className="settings-row graphics-options-row">
        <span id="settings-update-check-label" className="graphics-options-label">{t("settings.updates.check")}</span>
        <div className="graphics-options" role="group" aria-labelledby="settings-update-check-label">
          <button ref={checkButton} className="settings-option" type="button" aria-label={t("settings.updates.check")}
            aria-haspopup="dialog" aria-disabled={!!activity} onClick={() => {
              if (activity) return;
              setInstallFailed(false);
              setShowCheckDialog(true);
              void check();
            }}>
            {t("settings.updates.checkButton")}
          </button>
          {settings.supported && available && <button className="settings-option" type="button" disabled={!!activity}
            onClick={() => { void install(available.version); }}>{t("settings.updates.install")}</button>}
        </div>
      </div>
    </>}
    {error === "loadError" && <div className="settings-row">
      <button className="settings-option" type="button" onClick={() => { void load(); }}>{t("settings.updates.retry")}</button>
    </div>}
    {message && <div className="settings-guide-content"><p role="status">{message}</p></div>}
    {showCheckDialog && <AlertCard title={t("settings.updates.check")} message={checkMessage} onCancel={closeCheckDialog}
      details={!checking && available && <>
        {available.notes && <p className="settings-update-notes">{available.notes}</p>}
        {!settings?.supported && <p>{t("settings.updates.unsupported")}</p>}
      </>}
      actions={[
        { label: t("settings.updates.close"), onClick: closeCheckDialog },
        ...(!checking && settings?.supported && available ? [{
          label: t("settings.updates.install"), primary: true, onClick: () => {
            setShowCheckDialog(false);
            void install(available.version);
          },
        }] : []),
      ]} />}
  </>;
}
