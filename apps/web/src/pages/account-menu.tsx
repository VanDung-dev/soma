import { useContext, useEffect, useRef } from "react";
import { useLanguage } from "../shared/i18n";
import { shortcutLabels } from "../shared/keyboard/shortcuts";
import { LineIcon } from "../shared/ui/icons";
import { AccountContext } from "../shared/use-account";
import type { pageAtPath } from "./routes";

export function AccountMenu({ page }: { page: ReturnType<typeof pageAtPath> }) {
  const { t } = useLanguage();
  const session = useContext(AccountContext);
  const panel = useRef<HTMLDivElement>(null);
  const settingsShortcut = shortcutLabels("settings");
  useEffect(() => { panel.current?.hidePopover(); }, [page]);
  if (!session) return null;
  const { account, busy, error } = session;
  const signedIn = typeof account === "object";
  const status = signedIn ? account.email
    : t(busy === "signingIn" ? "settings.account.signingIn" : `settings.account.${account}`);

  return <>
    <button type="button" className="module-settings" popoverTarget="account-menu" aria-label={t("module.accountMenu")}
      title={t("module.accountMenu")} aria-current={page === "settings" ? "page" : undefined}>
      <LineIcon name="user" size={16} />
    </button>
    <div ref={panel} id="account-menu" className="account-menu" popover="auto" role="group" aria-label={t("module.accountMenu")}
      data-tauri-drag-region="false"
      onToggle={event => { if (event.newState === "open") void session.refresh(); }}
      onClick={event => { if (event.target instanceof Element && event.target.closest("a")) panel.current!.hidePopover(); }}>
      <p className="account-menu-status" role="status" title={signedIn ? account.email : undefined}>{status}</p>
      {error && <p className="account-menu-status" role="alert">{t(error)}</p>}
      {busy === "signingIn"
        ? <button type="button" onClick={session.cancelSignIn}>{t("settings.account.cancel")}</button>
        : account === "signedOut"
          ? <button type="button" className="account-menu-primary" onClick={() => { void session.signIn(); }}>{t("settings.account.signIn")}</button>
          : account === "unavailable"
            ? <button type="button" onClick={() => { void session.reload(); }}>{t("settings.account.retry")}</button>
            : null}
      <hr />
      {signedIn && <a href="/settings#account" draggable={false}>{t("settings.account")}</a>}
      <a href="/settings" draggable={false} aria-keyshortcuts={settingsShortcut.aria}>
        {t("app.settings")}{settingsShortcut.label && <kbd aria-hidden="true">{settingsShortcut.label}</kbd>}
      </a>
      {signedIn && <>
        <hr />
        <button type="button" disabled={busy === "signingOut"} onClick={() => { void session.signOut(); }}>{t("settings.account.signOut")}</button>
      </>}
    </div>
  </>;
}
