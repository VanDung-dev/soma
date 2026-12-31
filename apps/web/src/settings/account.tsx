import { isTauri } from "@tauri-apps/api/core";
import { useContext, useEffect } from "react";
import { useLanguage } from "../shared/i18n";
import { SettingsRow } from "../shared/ui/controls";
import { AccountContext } from "../shared/use-account";
import { LoginHistory } from "./login-history";
import { PackDownload } from "./pack-download";
import { VerificationRequest } from "./verification-request";

export function AccountControls() {
  const { language, t } = useLanguage();
  const session = useContext(AccountContext);
  const refresh = session?.refresh;

  useEffect(() => {
    if (!refresh) return;
    const load = () => { void refresh(); };
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [refresh]);

  if (!session) return null;
  const { account, busy, error } = session;
  const alert = error && <p className="shortcut-status" role="alert">{t(error)}</p>;
  if (account === "loading") return <p className="shortcut-status" role="status">{t("settings.account.loading")}</p>;
  if (account === "unavailable") return <SettingsRow label={<span role="status">{t("settings.account.unavailable")}</span>}>
    <button type="button" className="settings-option" onClick={() => { void session.reload(); }}>{t("settings.account.retry")}</button>
  </SettingsRow>;
  if (busy === "signingIn") return <SettingsRow label={<span role="status">{t("settings.account.signingIn")}</span>}>
    <button type="button" className="settings-option" onClick={session.cancelSignIn}>{t("settings.account.cancel")}</button>
  </SettingsRow>;
  if (account === "signedOut") return <>
    <SettingsRow label={t("settings.account.signedOut")}>
      <button type="button" className="settings-option" onClick={() => { void session.signIn(); }}>{t("settings.account.signIn")}</button>
    </SettingsRow>
    {alert}
  </>;

  const size = new Intl.NumberFormat(language, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  return <>
    <SettingsRow label={t("settings.account.email")}><span className="settings-value">{account.email}</span></SettingsRow>
    <SettingsRow label={t("settings.account.verification")}>
      <span className="settings-value">{t(`settings.account.verification.${account.verification.status}`)}</span>
    </SettingsRow>
    {account.verification.status !== "pending" && account.verification.status !== "verified" &&
      <VerificationRequest onSent={() => { void session.reload(); }} />}
    <SettingsRow label={t("settings.account.storage")}>
      <span className="settings-value">{t("settings.account.storageUsed", { used: size.format(account.used_bytes / 1e6), limit: size.format(account.limit_bytes / 1e6) })}</span>
    </SettingsRow>
    {isTauri() && account.verification.status === "verified" && <PackDownload />}
    <SettingsRow label={t("settings.account.session")}>
      <button type="button" className="settings-option" disabled={busy === "signingOut"} onClick={() => { void session.signOut(); }}>{t("settings.account.signOut")}</button>
    </SettingsRow>
    {alert}
    <LoginHistory key={account.id} />
  </>;
}
