import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { LanguageProvider, useLanguage } from "./shared/preferences/i18n";
import { HomePage } from "./home/page";
import { QuizPage } from "./quiz/page";
import { quizEditId, quizViewId, quizViewPath } from "./quiz/routes";
import { LessonsPage } from "./lessons/page";
import { useLessonHostExit } from "./shared/study/exit";
import type { LessonExitGuard } from "./shared/study/exit";
import { lessonEditId, lessonViewId, lessonViewPath } from "./lessons/routes";
import { closeStudyFile, readStudyFile } from "./shared/study/native-file";
import type { NativeStudyFile, StudyFileRequest } from "./shared/study/native-file";
import { AnatomyPage } from "./anatomy/page";
import { RadiologyPage } from "./radiology/page";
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
import { shortcutAction } from "./shared/preferences/shortcuts";

const pages = { home: HomePage, anatomy: AnatomyPage, radiology: RadiologyPage };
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
  const { t } = useLanguage();
  const editId = editorId(path);
  const [openFile, setOpenFile] = useState<NativeStudyFile>();
  const [cannotOpenFile, setCannotOpenFile] = useState<string>();
  const activeFile = openFile?.id === (editId ?? lessonViewId(path) ?? quizViewId(path)) ? openFile : undefined;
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
  const openNativeStudyFile = useEffectEvent(async (request: StudyFileRequest) => {
    let opened = false;
    try {
      if (activeFile?.progress_id === request.progress_id) return;
      const next = await readStudyFile(request);
      if (lessonExit.current?.needsAttention() && !await lessonExit.current.confirmExit()) return;
      const previous = openFile;
      setOpenFile(next);
      setCannotOpenFile(undefined);
      goTo(next.variant === "quiz" ? quizViewPath(next.id) : lessonViewPath(next.id));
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
    afterLessonExit(guard, () => {
      goTo(url.pathname, settingsSectionAt(url.hash));
      navLink?.focus({ preventScroll: true });
    });
  };
  return <GraphicsSettingsContext value={graphics}><CameraDevicesContext value={cameras}>
    <ModuleLayout page={page} onClick={navigate} updateAvailable={updates.result?.status === "available"}>
    {settings ? <SettingsPage section={section} fontSize={fontSize} updates={updates} />
      : Page ? <Page />
      : page === "lessons" ? <LessonsPage key={activeFile?.id} editId={editId} viewId={lessonViewId(path)} navigate={goTo} exitRef={lessonExit}
        file={activeFile?.variant === "lesson" ? activeFile : undefined} onFileSaved={file => setOpenFile({ ...file, variant: "lesson" })} />
      : page === "quiz" ? <QuizPage key={activeFile?.id} editId={editId} viewId={quizViewId(path)} navigate={goTo} exitRef={lessonExit}
        file={activeFile?.variant === "quiz" ? activeFile : undefined} onFileSaved={file => setOpenFile({ ...file, variant: "quiz" })} />
      : <PageMessage title="app.notFound" description="app.notFoundDescription" />}
    {cannotOpenFile && <AlertCard title={t("lessons.openFileErrorTitle")} message={t("lessons.openFileError", { name: cannotOpenFile })}
      onCancel={() => setCannotOpenFile(undefined)} actions={[{ label: t("lessons.closeFileAlert"), onClick: () => setCannotOpenFile(undefined) }]} />}
    </ModuleLayout>
  </CameraDevicesContext></GraphicsSettingsContext>;
}

export function App() {
  return <ThemeProvider><LanguageProvider><AppRoute /></LanguageProvider></ThemeProvider>;
}
