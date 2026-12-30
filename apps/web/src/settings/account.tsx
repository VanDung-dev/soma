import { invoke, isTauri } from "@tauri-apps/api/core";
import { useContext, useEffect, useState } from "react";
import { loadAccount } from "../shared/account";
import type { AccountState } from "../shared/account";
import { PackContext } from "../models/shared/pack";
import { useLanguage } from "../shared/i18n";
import { SettingsRow } from "../shared/ui/controls";
import { PackDownload } from "./pack-download";
import { VerificationRequest } from "./verification-request";

const desktop = isTauri();

const loginErrors = {
  account_locked: "settings.account.error.locked",
  google_not_configured: "settings.account.error.notConfigured",
} as const;

async function endSession() {
  if (desktop) return invoke("sign_out");
  const response = await fetch("/v1/auth/logout", { method: "POST" });
  if (!response.ok && response.status !== 401) throw new Error("Could not sign out");
}

export function AccountControls() {
  const { language, t } = useLanguage();
  const pack = useContext(PackContext);
  const [account, setAccount] = useState<AccountState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState(() => new URLSearchParams(window.location.search).get("login"));

  useEffect(() => () => {
    if (desktop) void invoke("cancel_sign_in").catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      void loadAccount(controller.signal).catch((): AccountState => "unavailable").then(next => {
        if (!controller.signal.aborted) setAccount(next);
      });
    };
    setAccount("loading");
    load();
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      window.removeEventListener("focus", load);
    };
  }, [attempt]);

  async function signIn() {
    setSigningIn(true);
    setLoginError(null);
    try {
      await invoke("sign_in", { messages: { done: t("settings.account.browser.done"), failed: t("settings.account.browser.failed") } });
      setAttempt(value => value + 1);
      void pack?.check();
    } catch (error) {
      if (error === "unavailable") setAccount("unavailable");
      else if (error !== "cancelled") setLoginError(String(error));
    }
    setSigningIn(false);
  }

  async function signOut() {
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      await endSession();
      setAccount("signedOut");
      if (desktop) void pack?.check();
    } catch {
      setSignOutFailed(true);
    }
    setSigningOut(false);
  }

  if (account === "loading") return <p className="shortcut-status" role="status">{t("settings.account.loading")}</p>;
  if (account === "unavailable") return <SettingsRow label={<span role="status">{t("settings.account.unavailable")}</span>}>
    <button type="button" className="settings-option" onClick={() => setAttempt(value => value + 1)}>{t("settings.account.retry")}</button>
  </SettingsRow>;
  if (signingIn) return <SettingsRow label={<span role="status">{t("settings.account.signingIn")}</span>}>
    <button type="button" className="settings-option" onClick={() => { void invoke("cancel_sign_in"); }}>{t("settings.account.cancel")}</button>
  </SettingsRow>;
  if (account === "signedOut") return <>
    <SettingsRow label={t("settings.account.signedOut")}>
      {desktop
        ? <button type="button" className="settings-option" onClick={() => { void signIn(); }}>{t("settings.account.signIn")}</button>
        : <a className="settings-option settings-document-link" href="/v1/auth/google/start">{t("settings.account.signIn")}</a>}
    </SettingsRow>
    {loginError && <p className="shortcut-status" role="alert">
      {t(loginErrors[loginError as keyof typeof loginErrors] ?? "settings.account.error.failed")}
    </p>}
  </>;

  const size = new Intl.NumberFormat(language, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  return <>
    <SettingsRow label={t("settings.account.email")}><span className="settings-value">{account.email}</span></SettingsRow>
    <SettingsRow label={t("settings.account.verification")}>
      <span className="settings-value">{t(`settings.account.verification.${account.verification.status}`)}</span>
    </SettingsRow>
    {account.verification.status !== "pending" && account.verification.status !== "verified" &&
      <VerificationRequest onSent={() => setAttempt(value => value + 1)} />}
    <SettingsRow label={t("settings.account.storage")}>
      <span className="settings-value">{t("settings.account.storageUsed", { used: size.format(account.used_bytes / 1e6), limit: size.format(account.limit_bytes / 1e6) })}</span>
    </SettingsRow>
    {desktop && account.verification.status === "verified" && <PackDownload />}
    <SettingsRow label={t("settings.account.session")}>
      <button type="button" className="settings-option" disabled={signingOut} onClick={() => { void signOut(); }}>{t("settings.account.signOut")}</button>
    </SettingsRow>
    {signOutFailed && <p className="shortcut-status" role="alert">{t("settings.account.error.signOut")}</p>}
  </>;
}
