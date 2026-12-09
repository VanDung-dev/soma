import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { LanguageProvider } from "./i18n";
import { HomePage } from "./home/page";
import { QuizPage } from "./quiz/page";
import { quizEditId, quizViewId } from "./quiz/routes";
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

const pages = { home: HomePage, anatomy: AnatomyPage };
const editorId = (path: string) => lessonEditId(path) ?? quizEditId(path);

function afterLessonExit(guard: LessonExitGuard | undefined, proceed: () => void) {
  if (guard) void guard.confirmExit().then(allowed => { if (allowed) proceed(); });
  else proceed();
}

function AppRoute() {
  const [{ path, section }, setRoute] = useState(() => ({
    path: window.location.pathname, section: settingsSectionAt(window.location.hash),
  }));
  const page = pageAtPath(path);
  const settings = page === "settings";
  const desktop = isTauri();
  const editId = editorId(path);
  const lessonExit = useRef<LessonExitGuard>(null);
  const desktopSettingsFrom = useRef("/home");
  const historyPosition = useRef<number>(window.history.state?.somaPosition ?? 0);
  const historyUrl = useRef(window.location.href);
  const checkingHistoryExit = useRef(false);
  const fontSize = useFontSize();
  const updates = useDesktopUpdates(desktop);
  const graphics = useGraphicsSettings();
  const cameras = useCameraDevices(settings || page === "anatomy");
  useLessonHostExit(lessonExit, !!editId, desktop);

  function exitGuardFor(next: string) {
    if (!editId || (pageAtPath(next) === page && editorId(next) === editId)) return;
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
    setRoute({ path: next, section: settingsSectionAt(window.location.hash) });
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
    if (desktop) {
      if (opensSettings && !settings) desktopSettingsFrom.current = path;
    } else {
      if (settings && opensSettings) window.history.replaceState(window.history.state, "", settingsHref(nextSection));
      else {
        const somaPosition = ++historyPosition.current;
        window.history.pushState({ somaPosition, settingsFrom: opensSettings ? path : undefined }, "", opensSettings ? settingsHref(nextSection) : next);
      }
      historyUrl.current = window.location.href;
    }
    setRoute({ path: next, section: nextSection });
  };
  const closeSettings = () => {
    if (!desktop && window.history.state?.settingsFrom) window.history.back();
    else goTo(desktop ? desktopSettingsFrom.current : "/home");
  };
  const handleSettingsShortcut = useEffectEvent((event: KeyboardEvent) => {
    const action = shortcutAction(event);
    if (action !== "settings" || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    if (settings) closeSettings();
    else afterLessonExit(exitGuardFor("/settings"), () => goTo("/settings"));
  });
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => handleSettingsShortcut(event);
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, []);
  const Page = page === "home" || page === "anatomy" ? pages[page] : null;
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
    afterLessonExit(guard, () => {
      goTo(url.pathname, settingsSectionAt(url.hash));
      navLink?.focus({ preventScroll: true });
    });
  };
  return <GraphicsSettingsContext value={graphics}><CameraDevicesContext value={cameras}>
    <ModuleLayout page={page} onClick={navigate} updateAvailable={updates.result?.status === "available"}>
    {settings ? <SettingsPage section={section} fontSize={fontSize} updates={updates} />
      : Page ? <Page />
      : page === "lessons" ? <LessonsPage editId={editId} viewId={lessonViewId(path)} navigate={goTo} exitRef={lessonExit} />
      : page === "quiz" ? <QuizPage editId={editId} viewId={quizViewId(path)} navigate={goTo} exitRef={lessonExit} />
      : page === "radiology" ? <PageMessage title="module.radiology" description="radiology.unavailable" />
      : <PageMessage title="app.notFound" description="app.notFoundDescription" />}
    </ModuleLayout>
  </CameraDevicesContext></GraphicsSettingsContext>;
}

export function App() {
  return <ThemeProvider><LanguageProvider><AppRoute /></LanguageProvider></ThemeProvider>;
}
