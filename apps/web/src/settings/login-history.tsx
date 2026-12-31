import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useLanguage } from "../shared/i18n";
import { SettingsRow } from "../shared/ui/controls";
import { browserName } from "./browser-name";

interface Login {
  occurred_at: string;
  client: "web" | "desktop";
  device: string;
  ip: string;
  current: boolean;
}

async function loadLogins(signal: AbortSignal) {
  if (isTauri()) {
    const history = await invoke<{ logins: Login[] } | null>("load_logins");
    if (!history) throw new Error("Signed out");
    return history.logins;
  }
  const response = await fetch("/v1/logins", { signal });
  if (!response.ok) throw new Error(`Sign-in history returned ${response.status}`);
  return (await response.json() as { logins: Login[] }).logins;
}

export function LoginHistory() {
  const { language, t } = useLanguage();
  const [logins, setLogins] = useState<Login[] | "failed">();

  useEffect(() => {
    const controller = new AbortController();
    void loadLogins(controller.signal).catch(reason => {
      if (!controller.signal.aborted) console.error("Could not load the sign-in history", reason);
      return "failed" as const;
    }).then(next => { if (!controller.signal.aborted) setLogins(next); });
    return () => controller.abort();
  }, []);

  if (!logins) return null;
  const time = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  return <>
    <h3 id="login-history" className="login-history-heading">{t("settings.account.logins")}</h3>
    {logins === "failed" ? <p className="shortcut-status" role="status">{t("settings.account.logins.error")}</p>
      : logins.length === 0 ? <p className="shortcut-status">{t("settings.account.logins.empty")}</p>
        : <ul className="login-history" aria-labelledby="login-history">
          {logins.map(login => <li key={login.occurred_at}>
            <SettingsRow label={<>
              {login.client === "desktop" ? login.device || t("settings.account.logins.desktop")
                : browserName(login.device) || t("settings.account.logins.unknown")}
              {login.current && <span className="login-current">{t("settings.account.logins.current")}</span>}
            </>}>
              <span className="settings-value">{t("settings.account.logins.from", { time: time.format(new Date(login.occurred_at)), ip: login.ip })}</span>
            </SettingsRow>
          </li>)}
        </ul>}
  </>;
}
