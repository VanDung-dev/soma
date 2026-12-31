import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { LanguageProvider, useLanguage } from "./shared/i18n";
import { HomePage } from "./home/page";
import { StudyPage } from "./study/page";
import { PackContext, usePack } from "./models/shared/pack";
import { studyDocumentPath, studyRouteAtPath } from "./study/routes";
import { useLessonHostExit } from "./study/shared/workspace/exit";
import type { LessonExitGuard } from "./study/shared/workspace/exit";
import { closeStudyFile, readStudyFile } from "./study/shared/storage/native-file";
import type { OpenStudyFile, StudyFileRequest } from "./study/shared/storage/native-file";
import { AnatomyPage } from "./models/anatomy/page";
import { RadiologyPage } from "./models/radiology/page";
import "./shared/viewer/style.css";
import { ModuleLayout } from "./pages/module-layout";
import { pageAtPath } from "./pages/routes";
import { PageMessage } from "./shared/ui/workspace-layout";
import { AlertCard } from "./shared/ui/alert-card";
import { ThemeProvider } from "./shared/preferences/theme";
import { SettingsPage, settingsHref, settingsSectionAt, type SettingsSection } from "./settings/page";
import { useFontSize } from "./shared/preferences/font-size";
import { useDesktopUpdates } from "./settings/updates";
import { GraphicsSettingsContext, useGraphicsSettings } from "./shared/viewer/use-graphics-settings";
import { CameraDevicesContext, useCameraDevices } from "./shared/camera-devices";
import { shortcutAction } from "./shared/keyboard/shortcuts";
import { AccountContext, useAccount } from "./shared/use-account";

const pages = { home: HomePage, anatomy: AnatomyPage, radiology: RadiologyPage };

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
  const { t } = useLanguage();
  const studyRoute = studyRouteAtPath(path);
  const editing = studyRoute?.id !== undefined && studyRoute.editing;
  const [openFile, setOpenFile] = useState<OpenStudyFile>();
  const [cannotOpenFile, setCannotOpenFile] = useState<string>();
  const activeFile = openFile && studyRoute?.id === openFile.id ? openFile : undefined;
  const lessonExit = useRef<LessonExitGuard>(null);
  const desktopSettingsFrom = useRef("/home");
  const historyPosition = useRef<number>(window.history.state?.somaPosition ?? 0);
  const historyUrl = useRef(window.location.href);
  const checkingHistoryExit = useRef(false);
  const fontSize = useFontSize();
  const updates = useDesktopUpdates(desktop);
  const graphics = useGraphicsSettings();
  const cameras = useCameraDevices(settings || page === "anatomy");
  const pack = usePack();
  const account = useAccount(() => { void pack.check(); });
  useLessonHostExit(lessonExit, editing, desktop);

  function exitGuardFor(next: string) {
    const nextRoute = studyRouteAtPath(next);
    if (!editing || (nextRoute?.id === studyRoute.id && nextRoute.editing)) return;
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
  const openNativeStudyFile = useEffectEvent(async (request: StudyFileRequest) => {
    let opened = false;
    try {
      if (activeFile?.progress_id === request.progress_id) return;
      const next = await readStudyFile(request);
      if (lessonExit.current?.needsAttention() && !await lessonExit.current.confirmExit()) return;
      const previous = openFile;
      setOpenFile(next);
      setCannotOpenFile(undefined);
      goTo(studyDocumentPath(next.id));
      opened = true;
      if (previous) void closeStudyFile(previous.id).catch(console.error);
    } catch (error) {
      console.error("Could not open the study file", error);
      setCannotOpenFile(request.name);
    } finally {
      if (!opened) void closeStudyFile(request.id).catch(console.error);
    }
  });
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let draining = false;
    let signalled = false;
    async function drain() {
      signalled = true;
      if (draining) return;
      draining = true;
      try {
        while (active && signalled) {
          signalled = false;
          const request = await invoke<StudyFileRequest | null>("next_study_file");
          if (!request || !active) continue;
          await openNativeStudyFile(request);
          signalled = true;
        }
      } catch (error) {
        console.error("Could not receive an open-file request", error);
      } finally {
        draining = false;
      }
    }
    const onOpen = new Channel<void>();
    onOpen.onmessage = () => { void drain(); };
    void invoke("listen_for_study_files", { onOpen }).then(drain).catch(console.error);
    return () => { active = false; };
  }, [desktop]);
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
  const Page = page === "home" || page === "anatomy" || page === "radiology" ? pages[page] : null;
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
    const focusVisible = event.currentTarget.dataset.focusSource === "keyboard";
    afterLessonExit(guard, () => {
      goTo(url.pathname, settingsSectionAt(url.hash));
      navLink?.focus({ preventScroll: true, focusVisible });
    });
  };
  return <GraphicsSettingsContext value={graphics}><CameraDevicesContext value={cameras}><PackContext value={pack}><AccountContext value={account}>
    <ModuleLayout page={page} onClick={navigate} updateAvailable={updates.result?.status === "available"}>
    {settings ? <SettingsPage section={section} fontSize={fontSize} updates={updates} onClose={closeSettings} />
      : Page ? <Page />
      : studyRoute ? <StudyPage key={activeFile?.id} route={studyRoute} navigate={goTo} exitRef={lessonExit}
        file={activeFile} onFileSaved={setOpenFile} />
      : <PageMessage title="app.notFound" description="app.notFoundDescription" />}
    {cannotOpenFile && <AlertCard title={t("lessons.openFileErrorTitle")} message={t("lessons.openFileError", { name: cannotOpenFile })}
      onCancel={() => setCannotOpenFile(undefined)} actions={[{ label: t("lessons.closeFileAlert"), onClick: () => setCannotOpenFile(undefined) }]} />}
    </ModuleLayout>
  </AccountContext></PackContext></CameraDevicesContext></GraphicsSettingsContext>;
}

export function App() {
  return <ThemeProvider><LanguageProvider><AppRoute /></LanguageProvider></ThemeProvider>;
}
