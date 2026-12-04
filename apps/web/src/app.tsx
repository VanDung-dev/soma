import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { LanguageProvider } from "./i18n";
import { HomePage } from "./home/page";
import { GamesPage } from "./games/page";
import { LessonsPage } from "./lessons/page";
import { useLessonHostExit } from "./lessons/exit";
import type { LessonExitGuard } from "./lessons/exit";
import { lessonEditId, lessonViewId } from "./lessons/routes";
import { AnatomyPage } from "./anatomy/page";
import "./viewer/style.css";
import { ModuleLayout } from "./pages/module-layout";
import { pageAtPath } from "./pages/routes";
import { PageMessage } from "./pages/workspace-layout";
import { ThemeProvider } from "./theme";
import { SettingsPage, settingsHref, settingsSectionAt, type SettingsSection } from "./settings/page";
import { useFontSize } from "./settings/font-size";
import { useDesktopUpdates } from "./settings/updates";
import { GraphicsSettingsContext, useGraphicsSettings } from "./pages/use-graphics-settings";
import { CameraDevicesContext, useCameraDevices } from "./anatomy/camera-devices";
import { shortcutAction } from "./shortcuts";

const pages = { home: HomePage, anatomy: AnatomyPage, games: GamesPage };

function AppRoute() {
  const [{ path, workspacePath, section }, setRoute] = useState(() => {
    const path = window.location.pathname;
    return { path, workspacePath: pageAtPath(path) === "settings" ? "" : path, section: settingsSectionAt(window.location.hash) };
  });
  const page = pageAtPath(path);
  const workspace = workspacePath ? pageAtPath(workspacePath) : null;
  const settings = page === "settings";
  const desktop = isTauri();
  const editId = lessonEditId(workspacePath);
  const lessonExit = useRef<LessonExitGuard>(null);
  const historyPosition = useRef<number>(window.history.state?.somaPosition ?? 0);
  const historyUrl = useRef(window.location.href);
  const checkingHistoryExit = useRef(false);
  const fontSize = useFontSize();
  const updates = useDesktopUpdates(desktop);
  const graphics = useGraphicsSettings();
  const cameras = useCameraDevices(settings || workspace === "anatomy");
  useLessonHostExit(lessonExit, !!editId, desktop);

  function exitGuardFor(next: string) {
    if (!editId || pageAtPath(next) === "settings" || lessonEditId(next) === editId) return;
    const guard = lessonExit.current;
    if (guard?.needsAttention()) return guard;
  }

  const syncHistory = useEffectEvent(async () => {
    if (checkingHistoryExit.current) return;
    const guard = exitGuardFor(window.location.pathname);
    if (guard) {
      checkingHistoryExit.current = true;
      try {
        if (!await guard.confirmExit()) {
          const nextPosition: number | undefined = window.history.state?.somaPosition;
          if (nextPosition !== undefined && nextPosition !== historyPosition.current) {
            window.history.go(historyPosition.current - nextPosition);
          } else {
            window.history.replaceState({ ...window.history.state, somaPosition: historyPosition.current }, "", historyUrl.current);
          }
          return;
        }
      } finally {
        checkingHistoryExit.current = false;
      }
    }
    const next = window.location.pathname;
    historyPosition.current = window.history.state?.somaPosition ?? 0;
    historyUrl.current = window.location.href;
    setRoute(current => ({ path: next, workspacePath: pageAtPath(next) === "settings" ? current.workspacePath : next,
      section: settingsSectionAt(window.location.hash) }));
  });
  useEffect(() => {
    if (!desktop && window.history.state?.somaPosition === undefined) {
      window.history.replaceState({ ...window.history.state, somaPosition: historyPosition.current }, "");
    }
    const sync = () => { void syncHistory(); };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [desktop]);
  const goTo = (next: string, nextSection: SettingsSection = "interface") => {
    const opensSettings = pageAtPath(next) === "settings";
    if (next === path && (!opensSettings || nextSection === section)) {
      if (opensSettings) document.getElementById("settings-section-title")?.focus({ preventScroll: true });
      return;
    }
    if (!desktop) {
      if (settings && opensSettings) window.history.replaceState(window.history.state, "", settingsHref(nextSection));
      else {
        const somaPosition = ++historyPosition.current;
        window.history.pushState({ somaPosition, settingsFrom: opensSettings ? workspacePath : undefined }, "", opensSettings ? settingsHref(nextSection) : next);
      }
      historyUrl.current = window.location.href;
    }
    if (opensSettings) {
      for (const popover of document.querySelectorAll<HTMLElement>('.model-space [popover="auto"]:popover-open')) popover.hidePopover();
    }
    setRoute({ path: next, workspacePath: opensSettings ? workspacePath : next, section: nextSection });
  };
  const closeSettings = () => {
    if (!desktop && window.history.state?.settingsFrom) window.history.back();
    else goTo(workspacePath || "/home");
  };
  const handleSettingsShortcut = useEffectEvent((event: KeyboardEvent) => {
    const action = shortcutAction(event);
    if (action !== "settings" || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    if (settings) closeSettings();
    else goTo("/settings");
  });
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => handleSettingsShortcut(event);
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, []);
  const Page = workspace && workspace !== "lessons" && workspace !== "settings" ? pages[workspace] : null;
  const navigate = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.protocol !== window.location.protocol || url.host !== window.location.host || url.search) return;
    if (desktop && url.pathname.startsWith("/licenses/")) {
      event.preventDefault();
      void invoke("open_attribution", { path: url.pathname });
      return;
    }
    const nextPage = pageAtPath(url.pathname);
    if (url.hash && (nextPage !== "settings" || settingsSectionAt(url.hash) === "interface")) return;
    if (desktop && url.pathname.endsWith("/ATTRIBUTION.md")) {
      event.preventDefault();
      void invoke("open_attribution", { path: url.pathname });
      return;
    }
    if (link.target && link.target !== "_self") return;
    const guard = exitGuardFor(url.pathname);
    if (!nextPage || (!desktop && !settings && nextPage !== "settings" && !guard)) return;
    event.preventDefault();
    if (settings && link.classList.contains("module-settings")) { closeSettings(); return; }
    const navLink = event.currentTarget.querySelector<HTMLAnchorElement>(`.module-nav a[href="/${nextPage}"]`);
    const navigateToLink = () => {
      goTo(url.pathname, settingsSectionAt(url.hash));
      navLink?.focus({ preventScroll: true });
    };
    if (guard) void guard.confirmExit().then(allowed => { if (allowed) navigateToLink(); });
    else navigateToLink();
  };
  return <GraphicsSettingsContext value={graphics}><CameraDevicesContext value={cameras}>
    <ModuleLayout page={page} onClick={navigate} updateAvailable={updates.result?.status === "available"}
      settings={settings ? <SettingsPage section={section} fontSize={fontSize} updates={updates}
      confirmUpdateInstall={() => lessonExit.current?.confirmExit() ?? Promise.resolve(true)} /> : undefined}>
    {Page ? <Page /> : workspace === "lessons" ? <LessonsPage editId={editId} viewId={lessonViewId(workspacePath)}
      studyVisible={!settings} navigate={goTo} exitRef={lessonExit} />
      : workspacePath && <PageMessage title="app.notFound" description="app.notFoundDescription" />}
    </ModuleLayout>
  </CameraDevicesContext></GraphicsSettingsContext>;
}

export function App() {
  return <ThemeProvider><LanguageProvider><AppRoute /></LanguageProvider></ThemeProvider>;
}
