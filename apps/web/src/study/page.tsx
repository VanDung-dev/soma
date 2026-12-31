import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import { getContent } from "../shared/core";
import { translateMessage, useLanguage } from "../shared/i18n";
import { AlertCard } from "../shared/ui/alert-card";
import type { Catalog } from "../shared/catalog/types";
import { emptyLessonText, LESSON_STORAGE_PREFIX, lessonText, newLessonId, nextLessonRevision, studyFileExtension } from "./shared/contract";
import type { Lesson } from "./shared/contract";
import { StudyImportIcon, StudyLibrary } from "./library/library";
import { removeLessonProgress } from "./shared/workspace/progress";
import { LessonConfirmProvider, useLessonConfirm, useLessonExportConfirm } from "./shared/workspace/confirm";
import { LessonScreen } from "./shared/workspace/screen";
import type { LessonExitGuard, StudyEditorExitHandle } from "./shared/workspace/exit";
import { StudyProjectWorkspace } from "./lessons/workspace";
import { exportLesson, importStudyDocument, LessonChangedError, listStudyDocuments, removeLesson, saveImportedLesson, saveLesson } from "./shared/storage/source";
import { loadLessonImages } from "./shared/storage/images";
import type { LessonImages } from "./shared/storage/images";
import { cloudAvailable, cloudState, downloadLesson, lessonSaved, listCloudLessons, purgeLesson, removeCloudLesson, restoreLesson, resumeCloudSync, syncLesson, unlinkLesson } from "./shared/storage/cloud";
import type { CloudProblem } from "./shared/storage/cloud";
import type { CloudLesson } from "./shared/storage/upload";
import { LessonCloudButton } from "./shared/cloud-button";
import { saveStudyFile } from "./shared/storage/native-file";
import type { OpenStudyFile } from "./shared/storage/native-file";
import { studyDocumentPath } from "./routes";
import type { StudyRoute } from "./routes";
import "./shared/workspace/presentation.css";
import "./lessons/questions.css";
import "./shared/rich-content.css";
import "./library/style.css";

type StudyPageProps = {
  route: StudyRoute;
  navigate: (path: string, settingsSection?: "account") => void;
  exitRef: Ref<LessonExitGuard>;
  file?: OpenStudyFile;
  onFileSaved?: (file: OpenStudyFile) => void;
};

function newLesson(): Lesson {
  return { id: newLessonId(), version: 1, title: emptyLessonText, summary: emptyLessonText, modelId: "", steps: [] };
}

function cloudOnlyLesson({ id, title = "", updated_at }: CloudLesson): Lesson {
  return { ...newLesson(), id, title: { vi: title, en: title }, updatedAt: Date.parse(updated_at) };
}

function trashedLesson(cloud: CloudLesson) {
  const until = Date.parse(cloud.trashed_until!);
  return { ...cloudOnlyLesson(cloud), updatedAt: until, daysLeft: Math.max(1, Math.ceil((until - Date.now()) / 86_400_000)) };
}

export function StudyPage(props: StudyPageProps) {
  return <LessonConfirmProvider><StudyPageContent {...props} /></LessonConfirmProvider>;
}

function StudyPageContent({ route, navigate, exitRef, file, onFileSaved }: StudyPageProps) {
  const { language, t } = useLanguage();
  const confirm = useLessonConfirm();
  const confirmExport = useLessonExportConfirm();
  const [documents, setDocuments] = useState<Lesson[]>([]);
  const [unreadableCount, setUnreadableCount] = useState(0);
  const [pending, setPending] = useState<Lesson>();
  const [error, setError] = useState<"load" | "save" | "import" | "remove" | "conflict">();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [exportingId, setExportingId] = useState<string>();
  const [exportFailed, setExportFailed] = useState(false);
  const [cloudProblem, setCloudProblem] = useState<{ id: string; problem: CloudProblem; linked?: boolean; failed?: "download" | "remove" | "restore" | "purge" }>();
  const [cloudLessons, setCloudLessons] = useState<CloudLesson[]>([]);
  const [trash, setTrash] = useState<CloudLesson[]>([]);
  const exportBusy = useRef(false);
  const importBusy = useRef(false);
  const saveBusy = useRef(false);
  const exitBusy = useRef(false);
  const exitAfterSave = useRef<(resume: typeof confirmExit) => void>(undefined);
  const editorExit = useRef<StudyEditorExitHandle>(null);
  const draftRevision = useRef(0);
  const stagedDraft = useRef<Lesson>(undefined);
  const changedElsewhere = useRef(new Set<string>());
  const conflicted = useRef(false);
  const [revision, setRevision] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (file) return;
    let active = true;
    void getContent().then(async () => {
      if (!active) return;
      const result = await listStudyDocuments();
      if (!active) return;
      applyLibrary(result);
      resumeCloudSync(result.documents.map(lesson => lesson.id));
    })
      .catch(cause => { if (active) { console.error("Lesson library failed", cause); setError("load"); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const activeId = route.id;
  const activeFile = file && file.id === activeId ? file : undefined;
  const editing = route.id !== undefined && route.editing;
  const savedLesson = activeFile?.lesson ?? documents.find(item => item.id === activeId);
  const unsavedDraft = editing && pending?.id === (activeFile?.lesson.id ?? activeId) ? pending : undefined;
  const draft = unsavedDraft ?? savedLesson;
  const libraryWarning = unreadableCount ? t("study.unreadable", { count: unreadableCount }) : undefined;
  useEffect(() => { title.current?.focus(); }, [activeId, editing]);
  const openLibrary = useEffectEvent(() => { if (!loading && !activeId) void refreshCloud(); });
  useEffect(() => { openLibrary(); }, [loading, activeId]);
  useEffect(() => {
    if (saving) return;
    const resume = exitAfterSave.current;
    exitAfterSave.current = undefined;
    resume?.(confirmExit);
  }, [saving]);
  const followOtherTabs = useEffectEvent(() => {
    if (!changedElsewhere.current.size || !document.hasFocus() || saveBusy.current || importBusy.current) return;
    void refreshLibrary().catch(cause => console.error("Study library refresh failed", cause));
  });
  useEffect(() => {
    const changed = ({ key }: StorageEvent) => {
      if (!key?.startsWith(LESSON_STORAGE_PREFIX)) return;
      changedElsewhere.current.add(key.slice(LESSON_STORAGE_PREFIX.length));
      followOtherTabs();
    };
    const focused = () => followOtherTabs();
    window.addEventListener("storage", changed);
    window.addEventListener("focus", focused);
    return () => { window.removeEventListener("storage", changed); window.removeEventListener("focus", focused); };
  }, []);
  useEffect(() => { if (!saving && !importing) followOtherTabs(); }, [saving, importing]);
  useImperativeHandle(exitRef, () => ({ needsAttention: needsExitAttention, confirmExit }));

  function applyLibrary(result: Awaited<ReturnType<typeof listStudyDocuments>>) {
    setDocuments(result.documents);
    setUnreadableCount(result.invalidKeys.length);
    for (const key of result.invalidKeys) console.error("Saved study document could not be read", key);
  }

  async function refreshLibrary(discard = false) {
    saveBusy.current = true;
    setSaving(true);
    const changed = changedElsewhere.current;
    changedElsewhere.current = new Set();
    const draftAtStart = draftRevision.current;
    const hadDraft = !!unsavedDraft;
    try {
      const result = await listStudyDocuments();
      const editor = editorExit.current;
      const hasDraft = hadDraft || draftRevision.current !== draftAtStart || editor?.hasUnstagedChanges() || editor?.isUploading();
      const current = documents.find(lesson => lesson.id === activeId);
      if (discard || current && changed.has(current.id) && !hasDraft) setRevision(value => value + 1);
      else if (current) {
        // Keep the copy this editor started from: the next save compares against it to detect a conflict.
        result.documents = [...result.documents.filter(lesson => lesson.id !== activeId), current];
      }
      applyLibrary(result);
    } catch (cause) {
      changed.forEach(id => changedElsewhere.current.add(id));
      throw cause;
    } finally {
      saveBusy.current = false;
      setSaving(false);
    }
  }

  async function resolveConflict(mine: Lesson, images?: LessonImages): Promise<boolean> {
    const choice = await confirm(t("lessons.confirmConflict", { name: lessonText(mine.title, language) || t("lessons.untitled") }),
      t("lessons.useOtherCopy"), t("lessons.saveAsCopy"), t("lessons.decideLater"));
    if (!choice) return false;
    if (choice === "save") {
      const named = (text: string, locale: "vi" | "en") => text.trim() && translateMessage("lessons.copyTitle", locale, { name: text });
      const copy: Lesson = { ...mine, id: newLessonId(), version: 1, createdAt: undefined, updatedAt: undefined,
        title: { ...mine.title, vi: named(mine.title.vi, "vi"), en: named(mine.title.en, "en") } };
      if (!await update(copy, images ?? await loadLessonImages(mine.id))) return false;
      await refreshLibrary(true).catch(cause => console.error("Study library refresh failed", cause));
      if (!exitBusy.current) navigate(studyDocumentPath(copy.id, true));
    } else {
      try { await refreshLibrary(true); }
      catch (cause) {
        console.error("Study library refresh failed", cause);
        return false;
      }
    }
    setPending(undefined);
    setError(undefined);
    return true;
  }

  async function update(next: Lesson, images?: LessonImages): Promise<boolean> {
    if (saveBusy.current) return false;
    conflicted.current = false;
    const draftAtStart = draftRevision.current;
    saveBusy.current = true;
    setSaving(true);
    const previous = activeFile?.lesson ?? documents.find(lesson => lesson.id === next.id);
    let revised = next;
    try {
      const revision = nextLessonRevision(next.version, previous, Date.now());
      revised = previous ? { ...next, version: revision.version } : next;
      const saved = { ...revised, ...revision };
      if (activeFile) {
        await saveStudyFile(activeFile, saved, language, images);
        onFileSaved?.({ ...activeFile, lesson: saved });
      } else {
        await saveLesson(saved, previous, images);
        lessonSaved(saved.id);
        setDocuments(current => previous ? current.map(lesson => lesson.id === saved.id ? saved : lesson) : [...current, saved]);
      }
      setPending(current => current === pending ? undefined : current);
      setError(undefined);
      return true;
    } catch (cause) {
      console.error("Lesson draft save failed", cause);
      setPending(current => current === pending ? revised : current);
      conflicted.current = cause instanceof LessonChangedError;
      setError(conflicted.current ? "conflict" : "save");
      if (!conflicted.current) return false;
    } finally {
      saveBusy.current = false;
      setSaving(false);
    }
    return resolveConflict(draftRevision.current === draftAtStart ? revised : stagedDraft.current!, images);
  }

  async function create() {
    if (saveBusy.current || importBusy.current) return;
    const next = newLesson();
    if (await update(next)) navigate(studyDocumentPath(next.id, true));
  }

  async function importFile(file: File) {
    if (importBusy.current || saveBusy.current) return;
    importBusy.current = true;
    setImporting(true);
    setError(undefined);
    try {
      const { lesson, images } = await importStudyDocument(file);
      const previous = documents.find(item => item.id === lesson.id);
      if (previous && !await confirm(t("lessons.confirmReplace", { name: lessonText(previous.title, language) || t("lessons.untitled") }), t("lessons.replace"))) return;
      const importedLesson = await saveImportedLesson(lesson, images, previous);
      lessonSaved(importedLesson.id);
      setDocuments(current => previous ? current.map(item => item.id === importedLesson.id ? importedLesson : item) : [...current, importedLesson]);
      setError(undefined);
      return importedLesson;
    } catch (cause) {
      console.error("Lesson import failed", cause);
      setError("import");
    } finally { importBusy.current = false; setImporting(false); }
  }

  async function refreshCloud() {
    if (!cloudAvailable) return;
    try {
      const listed = await listCloudLessons(documents.map(lesson => lesson.id));
      setCloudLessons(listed.lessons);
      setTrash(listed.trash);
    }
    catch (cause) { console.error("Could not list the cloud lessons", cause); }
  }

  async function download(id: string, replaces = false) {
    if (importBusy.current || saveBusy.current) return;
    importBusy.current = true;
    setImporting(true);
    try {
      await downloadLesson(id, replaces);
      setPending(undefined);
      await refreshLibrary(true).catch(cause => console.error("Study library refresh failed", cause));
      setError(undefined);
    } catch (problem) { setCloudProblem({ id, problem: problem as CloudProblem, failed: "download" }); }
    finally { importBusy.current = false; setImporting(false); }
  }

  async function removeFromCloud(id: string) {
    try {
      await removeCloudLesson(id, cloudLessons.find(lesson => lesson.id === id)?.etag);
      return true;
    } catch (problem) {
      setCloudProblem({ id, problem: problem as CloudProblem, failed: "remove" });
      return false;
    } finally { await refreshCloud(); }
  }

  async function changeTrash(id: string, failed: "restore" | "purge", change: () => Promise<void>) {
    if (importBusy.current || saveBusy.current) return false;
    saveBusy.current = true;
    setSaving(true);
    try {
      await change();
      return true;
    } catch (problem) {
      setCloudProblem({ id, problem: problem as CloudProblem, failed });
      return false;
    } finally {
      await refreshCloud();
      saveBusy.current = false;
      setSaving(false);
    }
  }

  async function purge({ id, title }: Lesson) {
    const { etag } = trash.find(lesson => lesson.id === id)!;
    const name = lessonText(title, language) || t("lessons.untitled");
    if (await confirm(t("study.trash.confirmPurge", { name }), t("study.trash.purge"))) await changeTrash(id, "purge", () => purgeLesson(id, etag));
  }

  async function remove(lesson: Lesson) {
    const name = lessonText(lesson.title, language) || t("lessons.untitled");
    if (!documents.some(item => item.id === lesson.id)) {
      if (await confirm(t("study.cloud.confirmDelete", { name }), t("study.cloud.delete"))) await removeFromCloud(lesson.id);
      return;
    }
    const state = cloudState(lesson.id);
    const inCloud = state !== "off" && state !== "removed";
    const choice = await (inCloud ? confirm(t("study.cloud.confirmRemove", { name }), t("study.cloud.removeBoth"), t("study.cloud.removeLocal"))
      : confirm(t("lessons.confirmRemove", { name }), t("lessons.remove")));
    if (!choice || inCloud && choice !== "save" && !await removeFromCloud(lesson.id)) return;
    try {
      await removeLesson(lesson);
      unlinkLesson(lesson.id);
      removeLessonProgress(lesson.id);
      setDocuments(current => current.filter(item => item.id !== lesson.id));
      setError(undefined);
      await refreshCloud();
    } catch (cause) {
      console.error("Lesson removal failed", cause);
      setError("remove");
    }
  }

  function stageDraft(next: Lesson) {
    draftRevision.current++;
    stagedDraft.current = next;
    setPending(next);
  }

  async function exportDocument(lesson: Lesson, catalog?: Catalog) {
    if (exportBusy.current) return;
    exportBusy.current = true;
    setExportingId(lesson.id);
    try {
      if (!await confirmExport(lesson)) return;
      await exportLesson(lesson, language, catalog, activeFile?.images);
    } catch (cause) {
      console.error("Could not export the study file", cause);
      setExportFailed(true);
    } finally {
      exportBusy.current = false;
      setExportingId(undefined);
    }
  }

  async function toggleCloud(lesson: Lesson) {
    const { id } = lesson;
    const state = cloudState(id);
    const name = lessonText(lesson.title, language) || t("lessons.untitled");
    if (state === "syncing") return;
    if (state === "synced" || state === "waiting") {
      const choice = await confirm(t("study.cloud.confirmStop", { name }), t("study.cloud.delete"), t("study.cloud.stop"));
      if (choice === "save") unlinkLesson(id);
      else if (choice) await removeFromCloud(id);
      return;
    }
    if (state === "removed") {
      const choice = await confirm(t("study.cloud.removed"), t("study.cloud.stop"), t("study.cloud.uploadAgain"));
      if (choice) unlinkLesson(id);
      if (choice !== "save") return;
    }
    try {
      let other = await syncLesson(id);
      while (other) {
        const choice = await confirm(t("study.cloud.confirmConflict", { name }), t("study.cloud.useCloud"), t("study.cloud.useLocal"), t("lessons.decideLater"));
        if (!choice) return;
        if (choice !== "save") { await download(id, true); return; }
        other = await syncLesson(id, other);
      }
    } catch (problem) { setCloudProblem({ id, problem: problem as CloudProblem, linked: state !== "off" }); }
  }

  function needsExitAttention() {
    const hasUnsaved = unsavedDraft && (!savedLesson || JSON.stringify({ ...unsavedDraft, version: savedLesson.version }) !== JSON.stringify(savedLesson));
    return editing && !!(exitBusy.current || saveBusy.current || error === "save" || error === "conflict" || hasUnsaved
      || editorExit.current?.hasUnstagedChanges() || editorExit.current?.isUploading());
  }

  async function saveBeforeExit() {
    const revision = draftRevision.current;
    const editor = editorExit.current;
    const saved = editor ? await editor.save() : unsavedDraft && await update(unsavedDraft);
    return !!saved && draftRevision.current === revision && !editorExit.current?.isUploading();
  }

  async function confirmExit(): Promise<boolean> {
    if (!needsExitAttention()) return true;
    if (exitBusy.current || exitAfterSave.current || editorExit.current?.isUploading()) return false;
    if (saveBusy.current) return new Promise(resolve => { exitAfterSave.current = resume => resolve(resume()); });
    exitBusy.current = true;
    try {
      if (activeFile || !await saveBeforeExit()) {
        if (conflicted.current) return false;
        const choice = await confirm(t("lessons.confirmDiscard"), t("lessons.exitWithoutSaving"), t("lessons.saveAndExit"), t("lessons.continueEditing"));
        if (!choice || choice === "save" && !await saveBeforeExit()) return false;
      }
      setPending(undefined);
      setError(undefined);
      return true;
    } finally {
      exitBusy.current = false;
    }
  }

  async function leave() {
    if (await confirmExit()) {
      setError(undefined);
      navigate("/study");
    }
  }

  async function toggleEditing() {
    if (!activeId) return;
    if (editing) {
      if (await confirmExit()) navigate(studyDocumentPath(activeId));
    } else {
      setError(undefined);
      navigate(studyDocumentPath(activeId, true));
    }
  }

  function cloudButton(lesson: Lesson) {
    return cloudAvailable && <LessonCloudButton id={lesson.id} onClick={() => void toggleCloud(lesson)} />;
  }

  const cloudOnly = cloudLessons.filter(lesson => !documents.some(item => item.id === lesson.id)).map(cloudOnlyLesson);

  return <>
    {draft ? <StudyProjectWorkspace key={activeId} lesson={draft} fileImages={activeFile?.images} progressId={activeFile?.progress_id} revision={revision}
      onBack={leave} onToggleEditing={() => void toggleEditing()} exporting={exportingId !== undefined}
      onExport={catalog => void exportDocument(draft, catalog)}
      authoring={editing ? { saved: savedLesson, saving, saveFailed: error === "save" || error === "conflict" ? error : undefined, autosave: !activeFile && error !== "conflict", cloud: savedLesson && !activeFile && cloudButton(savedLesson),
        onSave: update, onDraftChange: stageDraft, exitRef: editorExit } : undefined} />
      : activeId ? <LessonScreen mode={editing ? "edit" : "view"}>
          <h1 ref={title} tabIndex={-1}>{t("module.lessons")}</h1>
          <p role={loading ? "status" : "alert"}>{t(loading ? "study.loading" : error === "load" ? "study.loadError" : "lessons.notFound")}</p>
          <button className="lesson-button" onClick={() => navigate("/study")}>{t("study.library")}</button>
        </LessonScreen> : <main className="study-library-screen">
        <StudyLibrary documents={[...documents, ...cloudOnly]} cloudOnly={new Set(cloudOnly.map(lesson => lesson.id))} onDownload={lesson => void download(lesson.id)}
          trash={{ lessons: trash.map(trashedLesson), onRestore: ({ id }) => changeTrash(id, "restore", () => restoreLesson(id)), onPurge: lesson => void purge(lesson) }} loading={loading} importing={importing} titleRef={title} dragging={dragging} onDraggingChange={setDragging}
          error={error ? t(error === "load" ? "study.loadError" : error === "import" ? "study.importError" : error === "remove" ? "study.removeError" : "lessons.saveError")
            : libraryWarning || undefined}
          saving={saving} onCreate={create} onImport={importFile} onStart={lesson => navigate(studyDocumentPath(lesson.id))}
          exportingId={exportingId} onExport={lesson => void exportDocument(lesson)} onRemove={remove}
          cloudButton={cloudButton} />
      </main>}
    {!activeId && dragging && <div className="study-library-drop-overlay" role="status">
      <span className="study-import-symbol" aria-hidden="true"><StudyImportIcon /></span><strong>{t(importing ? "study.importing" : loading ? "study.loading" : "study.dropToImport")}</strong><span>{t("lessons.importFileHint", { extension: studyFileExtension })}</span>
    </div>}
    {exportFailed && <AlertCard title={t("lessons.exportShort")} message={t("lessons.exportError")}
      onCancel={() => setExportFailed(false)} actions={[{ label: t("lessons.closeFileAlert"), onClick: () => setExportFailed(false) }]} />}
    {cloudProblem && <AlertCard title="Soma Center" message={t(cloudProblem.failed && cloudProblem.problem === "unavailable" ? `study.cloud.${cloudProblem.failed}Failed` : `study.cloud.${cloudProblem.problem}`)} onCancel={() => setCloudProblem(undefined)}
      actions={[{ label: t("lessons.closeFileAlert"), onClick: () => setCloudProblem(undefined) },
        ...(cloudProblem.linked ? [{ label: t("study.cloud.stop"), onClick: () => { unlinkLesson(cloudProblem.id); setCloudProblem(undefined); } }] : []),
        ...(cloudProblem.problem === "unauthorized" || cloudProblem.problem === "account"
          ? [{ label: t("settings.account"), primary: true, onClick: () => navigate("/settings", "account") }] : [])]} />}
  </>;
}
