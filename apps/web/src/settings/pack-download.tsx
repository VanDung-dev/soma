import { invoke } from "@tauri-apps/api/core";
import { useContext } from "react";
import { PackContext } from "../models/shared/pack";
import { useLanguage } from "../shared/i18n";
import { SettingsRow } from "../shared/ui/controls";

const downloadErrors = {
  storage_full: "settings.pack.error.storage",
  verification_required: "settings.pack.error.access",
  access_revoked: "settings.pack.error.access",
  unauthorized: "settings.pack.error.access",
} as const;

export function PackDownload() {
  const { language, t } = useLanguage();
  const pack = useContext(PackContext);
  if (!pack) return null;
  const { offer, download } = pack;
  if (download && "percent" in download) return <SettingsRow label={t("settings.pack.downloading")}>
    <div className="update-progress pack-progress">
      <progress aria-label={t("settings.pack.downloading")} max={100} value={download.percent} />
      <span aria-hidden="true">{download.percent}%</span>
    </div>
    <button type="button" className="settings-option" onClick={() => { void invoke("cancel_pack_download"); }}>{t("settings.account.cancel")}</button>
  </SettingsRow>;
  if (!offer) return null;

  const { available, installed } = offer;
  const damaged = installed !== null && pack.error === "module.packInvalid";
  const wanted = available && (available.id !== installed?.id || damaged) ? available : undefined;
  const size = new Intl.NumberFormat(language, { style: "unit", unit: "megabyte", maximumFractionDigits: 0 });
  return <>
    {installed && !damaged && <SettingsRow label={t("settings.pack.label")}>
      <span className="settings-value">{installed.expiresAt
        ? t("settings.pack.installed", { date: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(installed.expiresAt * 1000) })
        : t("settings.pack.locked")}</span>
    </SettingsRow>}
    {wanted && <SettingsRow label={t(damaged ? "settings.pack.damaged" : installed ? "settings.pack.newer" : "settings.pack.available",
      { size: size.format(wanted.bytes / 1e6) })}>
      <button type="button" className="settings-option" onClick={() => { void pack.startDownload(wanted.id); }}>{t("settings.pack.download")}</button>
    </SettingsRow>}
    {!available && !installed && <SettingsRow label={t("settings.pack.label")}>
      <span className="settings-value">{t("settings.pack.none")}</span>
    </SettingsRow>}
    {download && "error" in download && <p className="shortcut-status" role="alert">
      {t(downloadErrors[download.error as keyof typeof downloadErrors] ?? "settings.pack.error.failed")}
    </p>}
  </>;
}
