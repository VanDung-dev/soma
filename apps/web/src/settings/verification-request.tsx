import { invoke, isTauri } from "@tauri-apps/api/core";
import { useState } from "react";
import type { FormEvent } from "react";
import { useLanguage } from "../shared/i18n";
import { SettingsOptions, SettingsRow } from "../shared/ui/controls";

type Role = "student" | "lecturer";

async function requestVerification(school: string, role: Role) {
  if (isTauri()) return invoke("request_verification", { school, role });
  const response = await fetch("/v1/verifications", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ school, role }),
  });
  if (response.status === 401) throw "unauthorized";
  if (!response.ok) throw (await response.json()).error;
}

export function VerificationRequest({ onSent }: { onSent: () => void }) {
  const { t } = useLanguage();
  const [school, setSchool] = useState("");
  const [role, setRole] = useState<Role>("student");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setFailed(false);
    try {
      await requestVerification(school.trim(), role);
      onSent();
    } catch (error) {
      if (error === "verification_exists" || error === "unauthorized") onSent();
      else setFailed(true);
    }
    setSending(false);
  }

  return <form className="settings-content" onSubmit={event => { void send(event); }}>
    <SettingsRow label={t("settings.account.verification.school")} htmlFor="verification-school">
      <input id="verification-school" className="settings-number settings-text" type="text" autoComplete="organization" required pattern=".*\S.*" maxLength={200}
        value={school} disabled={sending} onChange={event => setSchool(event.currentTarget.value)} />
    </SettingsRow>
    <SettingsOptions id="verification-role" label={t("settings.account.verification.role")} value={role} buttons disabled={sending} onChange={setRole}
      options={[["student", t("settings.account.verification.student")], ["lecturer", t("settings.account.verification.lecturer")]]} />
    <SettingsRow label={t("settings.account.verification.reason")}>
      <button type="submit" className="settings-option" disabled={sending}>{t("settings.account.verification.send")}</button>
    </SettingsRow>
    {failed && <p className="shortcut-status" role="alert">{t("settings.account.verification.error")}</p>}
  </form>;
}
