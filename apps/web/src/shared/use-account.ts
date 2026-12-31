import { createContext, useCallback, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { loadAccount, type AccountState } from "./account";
import { useLanguage, type MessageKey } from "./i18n";

export const accountsAvailable = import.meta.env.DEV;

const signInErrors: Partial<Record<string, MessageKey>> = {
  account_locked: "settings.account.error.locked",
  google_not_configured: "settings.account.error.notConfigured",
};

function signInError(code: string) {
  return signInErrors[code] ?? "settings.account.error.failed";
}

async function endSession() {
  if (isTauri()) return invoke("sign_out");
  const response = await fetch("/v1/auth/logout", { method: "POST" });
  if (!response.ok && response.status !== 401) throw new Error("Could not sign out");
}

export function useAccount(onDesktopSessionChange: () => void) {
  const { t } = useLanguage();
  const [account, setAccount] = useState<AccountState>("loading");
  const [busy, setBusy] = useState<"signingIn" | "signingOut">();
  const [error, setError] = useState<MessageKey | undefined>(() => {
    const code = new URLSearchParams(window.location.search).get("login");
    return code ? signInError(code) : undefined;
  });
  const loading = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++loading.current;
    const next = await loadAccount().catch((): AccountState => "unavailable");
    if (current === loading.current) setAccount(next);
  }, []);

  function reload() {
    setAccount("loading");
    return refresh();
  }

  async function signIn() {
    if (!isTauri()) {
      window.location.assign("/v1/auth/google/start");
      return;
    }
    setBusy("signingIn");
    setError(undefined);
    try {
      await invoke("sign_in", { messages: { done: t("settings.account.browser.done"), failed: t("settings.account.browser.failed") } });
      void reload();
      onDesktopSessionChange();
    } catch (reason) {
      if (reason === "unavailable") setAccount("unavailable");
      else if (reason !== "cancelled") setError(signInError(String(reason)));
    }
    setBusy(undefined);
  }

  async function signOut() {
    setBusy("signingOut");
    setError(undefined);
    try {
      await endSession();
      loading.current++;
      setAccount("signedOut");
      if (isTauri()) onDesktopSessionChange();
    } catch {
      setError("settings.account.error.signOut");
    }
    setBusy(undefined);
  }

  function cancelSignIn() {
    void invoke("cancel_sign_in");
  }

  return { account, busy, error, refresh, reload, signIn, cancelSignIn, signOut };
}

export const AccountContext = createContext<ReturnType<typeof useAccount> | null>(null);
