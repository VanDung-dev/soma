import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { ComponentType, Ref } from "react";
import { getContent } from "../core";
import { useLanguage } from "../i18n";
import { emptyLessonText, LessonValidationError, lessonText, readLesson } from "./contract";
import type { Lesson } from "./contract";
import { loadLessonImages, prepareImportedLesson, retainLessonImages, storeLessonImages } from "./images";
import { LessonImportIcon, LessonLibrary } from "./library";
import { LessonConfirmProvider, useLessonConfirm } from "./confirm";
import { LessonScreen } from "./screen";
import type { LessonExitGuard } from "./exit";
import type { StudyEditorExitHandle, StudyWorkspaceProps } from "./project-workspace";
import type { StudyWorkspaceVariant } from "./workspace";
import { newLessonId, nextLessonRevision, removeLesson, saveLesson } from "./source";
import type { LessonImages } from "./images";

export type StudyPageRoute = { editId?: string; viewId?: string; navigate: (path: string) => void; exitRef: Ref<LessonExitGuard> };

type StudyPageProps<T extends Lesson> = StudyPageRoute & {
  variant: StudyWorkspaceVariant;
  Workspace: ComponentType<StudyWorkspaceProps<T>>;
  paths: { library: string; edit: (id: string) => string; view: (id: string) => string };
  createDraft: () => T;
  loadLibrary: () => Promise<{ lessons: T[]; invalidKeys: string[]; failed?: number }>;
  importLesson: (file: File) => Promise<{ lesson: T; images: LessonImages }>;
  exportLesson: (lesson: T, language: string) => Promise<void>;
  migrate?: (lessons: readonly T[]) => void;
};

const pageMessages = {
  lesson: {
    module: "module.lessons", loading: "lessons.loading", loadError: "lessons.indexError", notFound: "lessons.notFound",
    library: "lessons.library", untitled: "lessons.untitled", remove: "lessons.confirmRemove", saveError: "lessons.saveError",
    unreadable: "lessons.unreadableCount",
  },
  quiz: {
    module: "module.quiz", loading: "quiz.loading", loadError: "quiz.loadError", notFound: "quiz.notFound",
    library: "quiz.library", untitled: "quiz.untitled", remove: "quiz.confirmDelete", saveError: "quiz.saveError",
    unreadable: "quiz.unreadable",
  },
} as const;

export function newStudyDraft(): Lesson {
  return { id: newLessonId(), version: 1, title: emptyLessonText, summary: emptyLessonText, modelId: "", steps: [] };
}

export function StudyProjectPage<T extends Lesson>(props: StudyPageProps<T>) {
  return <LessonConfirmProvider><StudyProjectPageContent {...props} /></LessonConfirmProvider>;
}

function StudyProjectPageContent<T extends Lesson>({
  editId, viewId, navigate, exitRef, variant, Workspace, paths, createDraft, loadLibrary, importLesson, exportLesson, migrate,
}: StudyPageProps<T>) {
  const { language, t } = useLanguage();
  const confirm = useLessonConfirm();
  const messages = pageMessages[variant];
  const [lessons, setLessons] = useState<T[]>([]);
  const [unreadableCount, setUnreadableCount] = useState(0);
  const [migrationFailures, setMigrationFailures] = useState(0);
  const [pending, setPending] = useState<T>();
  const [error, setError] = useState<"load" | "save" | "import" | "export">();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [exportingId, setExportingId] = useState<string>();
  const importBusy = useRef(false);
  const saveBusy = useRef(false);
  const exitBusy = useRef(false);
  const editorExit = useRef<StudyEditorExitHandle>(null);
  const draftRevision = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    void getContent().then(async () => {
      if (!active) return;
      const result = await loadLibrary();
      if (!active) return;
      setLessons(result.lessons);
      setUnreadableCount(result.invalidKeys.length);
      setMigrationFailures(result.failed ?? 0);
      for (const key of result.invalidKeys) console.error("Saved lesson could not be read", key);
      migrate?.(result.lessons);
    })
      .catch(cause => { if (active) { console.error("Lesson library failed", cause); setError("load"); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const activeId = editId || viewId;
  const editing = !!editId;
  const savedLesson = lessons.find(item => item.id === activeId);
  const unsavedDraft = editing && pending?.id === editId ? pending : undefined;
  const draft = unsavedDraft ?? savedLesson;
  useEffect(() => { title.current?.focus(); }, [editId, viewId]);
  useImperativeHandle(exitRef, () => ({ needsAttention: needsExitAttention, confirmExit }));

  async function update(next: T) {
    if (saveBusy.current) return false;
    saveBusy.current = true;
    setSaving(true);
    const previous = lessons.find(lesson => lesson.id === next.id);
    let revised = next;
    try {
      const revision = nextLessonRevision(next.version, previous, Date.now());
      revised = previous ? { ...next, version: revision.version } : next;
      const saved = { ...revised, ...revision };
      await saveLesson(saved, previous);
      setLessons(current => previous ? current.map(lesson => lesson.id === saved.id ? saved : lesson) : [...current, saved]);
      setPending(current => current === pending ? undefined : current);
      setError(undefined);
      return true;
    } catch (cause) {
      console.error("Lesson draft save failed", cause);
      setPending(current => current === pending ? revised : current);
      setError("save");
      return false;
    } finally {
      saveBusy.current = false;
      setSaving(false);
    }
  }

  async function create() {
    if (saveBusy.current || importBusy.current) return;
    const next = createDraft();
    await update(next);
    navigate(paths.edit(next.id));
  }

  async function importFile(file: File) {
    if (importBusy.current || saveBusy.current) return;
    importBusy.current = true;
    setImporting(true);
    setError(undefined);
    try {
      const { lesson, images } = await importLesson(file);
      const previous = lessons.find(item => item.id === lesson.id);
      if (previous && !await confirm(t("lessons.confirmReplace", { name: lessonText(previous.title, language) || t(messages.untitled) }), t("lessons.replace"))) return;
      const storedImages = await loadLessonImages(lesson.id);
      const previousPaths = new Set(storedImages.keys());
      const { importedLesson, additions } = await prepareImportedLesson(lesson, previous, storedImages, images);
      if (additions.size) await storeLessonImages(lesson.id, additions);
      try { await saveLesson(importedLesson, previous); }
      catch (error) {
        await retainLessonImages(lesson.id, previousPaths, previous).catch(cleanupError => console.error("Lesson import rollback failed", cleanupError));
        throw error;
      }
      setLessons(current => previous ? current.map(item => item.id === importedLesson.id ? importedLesson : item) : [...current, importedLesson]);
      migrate?.([importedLesson]);
      setError(undefined);
      return importedLesson;
    } catch (cause) {
      console.error("Lesson import failed", cause);
      setError("import");
    } finally { importBusy.current = false; setImporting(false); }
  }

  async function handleExport(lesson: T) {
    setExportingId(lesson.id);
    try {
      readLesson(lesson, true);
      setError(undefined);
      await exportLesson(lesson, language);
    } catch (cause) {
      if (!(cause instanceof LessonValidationError)) console.error("Lesson export failed", cause);
      setError("export");
    } finally {
      setExportingId(undefined);
    }
  }

  async function remove(lesson: T) {
    if (!await confirm(t(messages.remove), t("lessons.remove"))) return;
    try {
      await removeLesson(lesson);
      setLessons(current => current.filter(item => item.id !== lesson.id));
      setError(undefined);
    } catch (cause) {
      console.error("Lesson removal failed", cause);
      setError("save");
    }
  }

  function stageDraft(next: T) {
    draftRevision.current++;
    setPending(next);
  }

  function needsExitAttention() {
    const hasUnsaved = unsavedDraft && (!savedLesson || JSON.stringify({ ...unsavedDraft, version: savedLesson.version }) !== JSON.stringify(savedLesson));
    return editing && !!(exitBusy.current || saveBusy.current || error === "save" || hasUnsaved
      || editorExit.current?.hasUnstagedChanges() || editorExit.current?.isUploading());
  }

  async function confirmExit() {
    if (!needsExitAttention()) return true;
    if (exitBusy.current || saveBusy.current || editorExit.current?.isUploading()) return false;
    exitBusy.current = true;
    try {
      const choice = await confirm(t("lessons.confirmDiscard"), t("lessons.exitWithoutSaving"), t("lessons.saveAndExit"), t("lessons.continueEditing"));
      if (!choice) return false;
      if (choice === "save") {
        const revision = draftRevision.current;
        const editor = editorExit.current;
        const saved = editor ? await editor.save() : unsavedDraft && await update(unsavedDraft);
        if (!saved || draftRevision.current !== revision || editorExit.current?.isUploading()) return false;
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
      navigate(paths.library);
    }
  }

  return <>
    {draft ? <Workspace key={draft.id} lesson={draft} onBack={leave}
      authoring={editing ? { saved: savedLesson, saving, saveFailed: error === "save", onSave: update, onDraftChange: stageDraft, exitRef: editorExit } : undefined} />
      : <LessonScreen variant={variant} mode={editing ? "edit" : viewId ? "view" : "library"}>
        {activeId ? <>
          <h1 ref={title} tabIndex={-1}>{t(messages.module)}</h1>
          <p role={loading ? "status" : "alert"}>{t(loading ? messages.loading : error === "load" ? messages.loadError : messages.notFound)}</p>
          <button className={`${variant}-button`} onClick={() => navigate(paths.library)}>{t(messages.library)}</button>
        </> : <LessonLibrary variant={variant} lessons={lessons} loading={loading} importing={importing} exportingId={exportingId} titleRef={title} dragging={dragging} onDraggingChange={setDragging}
          error={error ? t(error === "load" ? messages.loadError : error === "import" ? "lessons.importError"
            : error === "export" ? "lessons.exportError" : messages.saveError)
            : migrationFailures ? t("quiz.migrationError", { count: migrationFailures })
            : unreadableCount ? t(messages.unreadable, { count: unreadableCount }) : undefined}
          saving={saving} onCreate={create} onImport={importFile} onStart={lesson => navigate(paths.view(lesson.id))}
          onEdit={lesson => { setError(pending?.id === lesson.id ? "save" : undefined); navigate(paths.edit(lesson.id)); }}
          onExport={lesson => { void handleExport(lesson); }} onRemove={remove} />}
      </LessonScreen>}
    {!activeId && dragging && <div className={`${variant}-library-drop-overlay`} role="status">
      <span className={`${variant}-import-symbol`} aria-hidden="true"><LessonImportIcon /></span><strong>{t(importing ? "lessons.importing" : loading ? messages.loading : "lessons.dropToImport")}</strong><span>{t("lessons.importFileHint")}</span>
    </div>}
  </>;
}
