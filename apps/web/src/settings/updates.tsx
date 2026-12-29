import { Channel, invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../shared/i18n";
import { AlertCard } from "../shared/ui/alert-card";
import { SettingsOptions, SettingsRow, SettingsSwitch } from "../shared/ui/controls";

type UpdatePreferences = { includePrerelease: boolean; checkOnStartup: boolean };
type UpdateSettings = UpdatePreferences & { currentVersion: string; supported: boolean };
type CheckResult = { status: "noRelease" | "current" } | { status: "ahead"; version: string }
  | { status: "available"; version: string; notes: string | null };
type InstallStage = "downloading" | "ready" | "installing" | "failed";
type UpdateError = "loadError" | "saveError" | "checkError";

type ReleaseBlock = { type: "heading" | "paragraph"; text: string } | { type: "list"; items: string[] };

function releaseBlocks(notes: string): ReleaseBlock[] {
  const blocks: ReleaseBlock[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  const flushItems = () => {
    if (items.length) blocks.push({ type: "list", items });
    items = [];
  };

  for (const line of notes.split(/\r?\n/)) {
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const item = line.match(/^\s*[-*+]\s+(.+)$/);
    if (heading?.[1]) {
      flushParagraph();
      flushItems();
      blocks.push({ type: "heading", text: heading[1] });
    } else if (item?.[1]) {
      flushParagraph();
      items.push(item[1]);
    } else if (!line.trim()) {
      flushParagraph();
      flushItems();
    } else {
      flushItems();
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushItems();
  return blocks;
}

function ReleaseInlineText({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`|\*\*[^*]+\*\*)/g);
  return <>{parts.map((part, index) => {
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link?.[1] && link[2]) return <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return part;
  })}</>;
}

function ReleaseNotes({ notes }: { notes: string }) {
  return <div className="update-release-notes">
    {releaseBlocks(notes).map((block, index) => block.type === "heading"
      ? <h3 key={index}><ReleaseInlineText text={block.text} /></h3>
      : block.type === "list"
        ? <ul key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}><ReleaseInlineText text={item} /></li>)}</ul>
        : <p key={index}><ReleaseInlineText text={block.text} /></p>)}
  </div>;
}

export function useDesktopUpdates(desktop: boolean) {
  const { language } = useLanguage();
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
      setResult((await invoke<CheckResult | null>("check_for_update", { onStartup, language })) ?? undefined);
    } catch {
      setResult(undefined);
      setError("checkError");
    } finally {
      setActivity(undefined);
    }
  }

  return { settings, result, activity, saving, error, load, check, setPreferences };
}

export function UpdateControls({ updates }: {
  updates: ReturnType<typeof useDesktopUpdates>;
}) {
  const { t } = useLanguage();
  const { settings, result, saving, error, load, check, setPreferences } = updates;
  const [install, setInstall] = useState<InstallStage>();
  const [progress, setProgress] = useState<number>();
  const [showDialog, setShowDialog] = useState(false);
  const checkButton = useRef<HTMLButtonElement>(null);
  const downloading = useRef(false);
  const activity = updates.activity ?? (saving ? "saving" : undefined);

  useEffect(() => () => {
    if (downloading.current) void invoke("cancel_update").catch(() => {});
  }, []);

  useEffect(() => {
    if (result?.status === "available" && updates.activity !== "checking") setShowDialog(true);
  }, [result, updates.activity]);

  async function downloadUpdate(version: string) {
    setProgress(undefined);
    setInstall("downloading");
    downloading.current = true;
    try {
      const ready = await invoke<boolean>("download_update", { version, onProgress: new Channel<number>(setProgress) });
      if (ready) setInstall(stage => stage === "downloading" ? "ready" : stage);
    } catch {
      setInstall("failed");
    } finally {
      downloading.current = false;
    }
  }

  async function installUpdate(version: string) {
    setInstall("installing");
    try {
      await invoke("install_update", { version });
    } catch {
      setInstall("failed");
    }
  }

  function closeDialog() {
    setInstall(undefined);
    setShowDialog(false);
    requestAnimationFrame(() => checkButton.current?.focus({ preventScroll: true }));
  }

  async function cancelUpdate() {
    await invoke("cancel_update").catch(() => {});
    closeDialog();
  }

  const checking = updates.activity === "checking";
  const available = result?.status === "available" ? result : undefined;
  const upToDate = !checking && error !== "checkError" && (result?.status === "current" || result?.status === "noRelease");
  const checkMessage = checking ? t("settings.updates.checking")
    : error === "checkError" ? t("settings.updates.checkError")
    : install === "failed" ? t("settings.updates.installError")
    : result && "version" in result ? t(`settings.updates.${result.status}`, { version: result.version })
    : t("settings.updates.current");
  const percent = install === "downloading" ? progress : 100;
  const releaseNotes = available?.notes?.trim();
  const message = activity && !checking ? t(`settings.updates.${activity}`)
    : error && error !== "checkError" ? t(`settings.updates.${error}`) : "";

  return <>
    {settings && <>
      <SettingsRow label={t("settings.updates.version")}>
        <span>{settings.currentVersion}</span>
      </SettingsRow>
      <SettingsOptions id="settings-update-channel" label={t("settings.updates.channel")} buttons
        value={settings.includePrerelease ? "preview" : "stable"} disabled={!!activity}
        options={[["stable", t("settings.updates.release")], ["preview", t("settings.updates.prerelease")]]}
        onChange={channel => { void setPreferences({ includePrerelease: channel === "preview" }); }} />
      <SettingsSwitch id="settings-update-on-startup" label={t("settings.updates.onStartup")} checked={settings.checkOnStartup}
        disabled={saving} onChange={checkOnStartup => { void setPreferences({ checkOnStartup }); }} />
      <SettingsRow label={t("settings.updates.check")} labelId="settings-update-check-label" className="graphics-options-row">
        <div className="graphics-options" role="group" aria-labelledby="settings-update-check-label">
          <button ref={checkButton} className="settings-option" type="button" aria-label={t("settings.updates.check")}
            aria-haspopup="dialog" aria-disabled={!!activity} onClick={() => {
              if (activity) return;
              setShowDialog(true);
              void check();
            }}>
            {t("settings.updates.checkButton")}
          </button>
        </div>
      </SettingsRow>
    </>}
    {error === "loadError" && <div className="settings-row">
      <button className="settings-option" type="button" onClick={() => { void load(); }}>{t("settings.updates.retry")}</button>
    </div>}
    {message && <div className="settings-guide-content"><p role="status">{message}</p></div>}
    {showDialog && (available && install && install !== "failed"
      ? <AlertCard key="install" title={t("settings.updates.installTitle", { version: available.version })} message={t(`settings.updates.${install}`)}
        variant={install === "ready" ? "success" : "pending"} onCancel={() => { if (install !== "installing") void cancelUpdate(); }}
        details={<div className="update-progress">
          <progress aria-label={t("settings.updates.downloading")} max={100} value={percent} />
          <span aria-hidden="true">{percent !== undefined && `${percent}%`}</span>
        </div>}
        actions={install === "installing" ? [] : [
          { label: t("lessons.cancel"), onClick: () => { void cancelUpdate(); } },
          ...(install === "ready" ? [{
            label: t("settings.updates.restart"), primary: true, onClick: () => { void installUpdate(available.version); },
          }] : []),
        ]} />
      : <AlertCard key="check" title={t("settings.updates.check")} message={checkMessage} onCancel={closeDialog}
        variant={checking ? "pending" : upToDate ? "success" : "alert"}
        details={!checking && available && install !== "failed" && <div className="update-release-content">
          {releaseNotes
            ? <ReleaseNotes notes={releaseNotes} />
            : <p>{t("settings.updates.noReleaseNotes")}</p>}
        </div>}
        actions={[
          { label: t(available ? "settings.updates.later" : "lessons.closeFileAlert"), onClick: closeDialog },
          ...(!checking && settings?.supported && available ? [{
            label: t(install === "failed" ? "settings.updates.retry" : "settings.updates.install"), primary: true,
            onClick: () => { void downloadUpdate(available.version); },
          }] : []),
        ]} />)}
  </>;
}
