import type { MouseEventHandler, ReactNode } from "react";
import { useContext, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { Menu } from "@tauri-apps/api/menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useLanguage } from "../shared/i18n";
import { PackContext } from "../models/shared/pack";
import { AlertCard } from "../shared/ui/alert-card";
import { SettingsSwitch } from "../shared/ui/controls";
import { LineIcon } from "../shared/ui/icons";
import { shortcutLabels, useShortcutBindings } from "../shared/keyboard/shortcuts";
import { accountsAvailable } from "../shared/use-account";
import { AccountMenu } from "./account-menu";
import type { pageAtPath } from "./routes";
import "../shared/ui/workspace.css";

export function ModuleLayout({ children, page, onClick, updateAvailable }: {
  children: ReactNode; page: ReturnType<typeof pageAtPath>; onClick?: MouseEventHandler<HTMLDivElement>;
  updateAvailable?: boolean;
}) {
  const tauri = isTauri();
  const suppressContextMenu = tauri && import.meta.env.DEV;
  const macOS = tauri && /Macintosh|Mac OS X/.test(navigator.userAgent);
  const windows = tauri && /Windows/.test(navigator.userAgent);
  const { t } = useLanguage();
  const pack = useContext(PackContext);
  const [packErrorOpen, setPackErrorOpen] = useState(false);
  useShortcutBindings();
  const settingsShortcut = shortcutLabels("settings");
  const downloading = pack?.download && "percent" in pack.download ? pack.download.percent : undefined;
  const packOffered = pack?.offer?.available && pack.offer.available.id !== pack.offer.installed?.id;
  const preferences = useRef<HTMLDivElement>(null);
  const previousPage = useRef(page);
  const title = t(page === "settings" ? "app.settings" : page ? `module.${page}` : "app.notFound");
  useEffect(() => { document.title = `Soma — ${title}`; }, [title]);
  useEffect(() => {
    if (previousPage.current === "settings" && page !== "settings"
      && (document.activeElement === document.body || document.activeElement === null)) {
      const control = preferences.current?.querySelector<HTMLElement>(".module-settings");
      control?.focus({ preventScroll: true, focusVisible: control.closest<HTMLElement>(".module-page")?.dataset.focusSource === "keyboard" });
    }
    previousPage.current = page;
  }, [page]);
  useEffect(() => {
    if (!suppressContextMenu) return;
    let disposed = false;
    let menu: Menu | undefined;
    let menuPromise: Promise<Menu> | undefined;
    const popup = async (x: number, y: number) => {
      menuPromise ??= Menu.new({ items: [
        { item: "Cut" }, { item: "Copy" }, { item: "Paste" }, { item: "SelectAll" },
      ] }).then(created => {
        if (disposed) void created.close(); else menu = created;
        return created;
      });
      const contextMenu = await menuPromise;
      if (!disposed) await contextMenu.popup(new PhysicalPosition(x * window.devicePixelRatio, y * window.devicePixelRatio));
    };
    const contextMenu = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(".model-canvas")) return;
      event.preventDefault();
      void popup(event.clientX, event.clientY);
    };
    const frameContextMenu = (event: MessageEvent) => {
      const data = event.data;
      const frame = [...document.querySelectorAll<HTMLIFrameElement>("iframe.wikipedia-article")]
        .find(candidate => candidate.contentWindow === event.source);
      if (!frame || data?.type !== "wikipedia:contextmenu-open" || !Number.isFinite(data.x) || !Number.isFinite(data.y)) return;
      const bounds = frame.getBoundingClientRect();
      void popup(bounds.left + data.x, bounds.top + data.y);
    };
    document.addEventListener("contextmenu", contextMenu);
    window.addEventListener("message", frameContextMenu);
    return () => {
      disposed = true;
      document.removeEventListener("contextmenu", contextMenu);
      window.removeEventListener("message", frameContextMenu);
      if (menu) void menu.close();
    };
  }, [suppressContextMenu]);

  return <div className={`module-page${macOS ? " macos-window" : ""}${windows ? " windows-window" : ""}`} onClick={onClick}
    onDragStart={event => {
      if (event.target instanceof HTMLElement && !event.target.isContentEditable && event.target.closest("a, img")) event.preventDefault();
    }}
    onPointerDownCapture={event => { event.currentTarget.dataset.focusSource = "pointer"; }}
    onKeyDownCapture={event => {
      if (["Tab", "Enter", " ", "Home", "End", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.currentTarget.dataset.focusSource = "keyboard";
      }
    }}>
    <header className="module-header" data-tauri-drag-region={macOS || windows ? "deep" : undefined}>
      <a className="module-brand" href="/home" draggable={false} aria-label={t("home.brand.label")}>Soma</a>
      <nav className="module-nav" aria-label={t("app.navigation.label")}>
        <a href="/home" draggable={false} aria-current={page === "home" ? "page" : undefined}>{t("module.home")}</a>
        <a href="/anatomy" draggable={false} aria-current={page === "anatomy" ? "page" : undefined}>{t("module.anatomy")}</a>
        <a href="/radiology" draggable={false} aria-current={page === "radiology" ? "page" : undefined}>{t("module.radiology")}</a>
        <a href="/study" draggable={false} aria-current={page === "study" ? "page" : undefined}>{t("module.study")}</a>
      </nav>
      <div ref={preferences} className="module-preferences">
        {tauri && updateAvailable && page !== "settings" && <a className="module-update-link" href="/settings#updates" draggable={false}>
          {t("settings.updates.notice")}
        </a>}
        {(downloading !== undefined || packOffered) && page !== "settings" && <a className="module-update-link" href="/settings#account" draggable={false}>
          {downloading === undefined ? t("module.packDownload") : t("module.packDownloading", { percent: String(downloading) })}
        </a>}
        {pack && pack.models.length > 0 && <SettingsSwitch id="pack-mode" className="pack-mode"
          role="switch" label={t("module.pack")} checked={pack.enabled} onChange={enabled => pack.change({ enabled })} />}
        {pack?.error && <button type="button" className="module-update-link" onClick={() => setPackErrorOpen(true)}>
          {t("module.packError")}
        </button>}
        {accountsAvailable ? <AccountMenu page={page} />
          : <a className="module-settings" href="/settings" draggable={false} aria-current={page === "settings" ? "page" : undefined}
            aria-label={t("app.settings")} aria-keyshortcuts={settingsShortcut.aria}
            title={`${t("app.settings")}${settingsShortcut.label ? ` (${settingsShortcut.label})` : ""}`}>
            <LineIcon name="cog" size={16} />
          </a>}
      </div>
      {windows && <div className="window-controls">
        <button className="window-control" aria-label={t("window.minimize")} title={t("window.minimize")} onClick={() => { void getCurrentWindow().minimize(); }}><span className="window-control-icon minimize" /></button>
        <button className="window-control" aria-label={t("window.maximizeRestore")} title={t("window.maximizeRestore")} onClick={() => { void getCurrentWindow().toggleMaximize(); }}><span className="window-control-icon maximize" /></button>
        <button className="window-control window-control-close" aria-label={t("window.close")} title={t("window.close")} onClick={() => { void getCurrentWindow().close(); }}><span className="window-control-icon close" /></button>
      </div>}
    </header>
    {packErrorOpen && pack?.error && <AlertCard title={t("module.packError")} message={t(pack.error)}
      onCancel={() => setPackErrorOpen(false)} actions={[{ label: t("lessons.closeFileAlert"), onClick: () => setPackErrorOpen(false) }]} />}
    <div className="module-content" data-page={page}>
      {page === "settings" ? children : <div className="model-space">{children}</div>}
    </div>
  </div>;
}
