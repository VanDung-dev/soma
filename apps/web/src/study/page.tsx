import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { Ref } from "react";
import { getContent } from "../shared/core";
import { useLanguage } from "../shared/i18n";
import { AlertCard } from "../shared/ui/alert-card";
import type { Catalog } from "../shared/catalog/types";
import { emptyLessonText, lessonText, newLessonId, nextLessonRevision, studyFileExtension } from "./shared/contract";
import type { Lesson } from "./shared/contract";
import { StudyImportIcon, StudyLibrary } from "./library/library";
import { LessonConfirmProvider, useLessonConfirm } from "./shared/workspace/confirm";
import { LessonScreen } from "./shared/workspace/screen";
import type { LessonExitGuard, StudyEditorExitHandle } from "./shared/workspace/exit";
import { StudyProjectWorkspace } from "./lessons/workspace";
import { exportLesson, importStudyDocument, listStudyDocuments, removeLesson, saveImportedLesson, saveLesson } from "./shared/storage/source";
import type { LessonImages } from "./shared/storage/images";
import { saveStudyFile } from "./shared/storage/native-file";
import type { OpenStudyFile } from "./shared/storage/native-file";
import { studyDocumentPath } from "./routes";
import type { StudyRoute } from "./routes";
import "./shared/workspace/presentation.css";
import "./lessons/style.css";
import "./lessons/questions.css";
import "./shared/rich-content.css";
import "./library/style.css";

type StudyPageProps = {
  route: StudyRoute;
  navigate: (path: string) => void;
  exitRef: Ref<LessonExitGuard>;
  file?: OpenStudyFile;
  onFileSaved?: (file: OpenStudyFile) => void;
};

function newLesson(): Lesson {
  return { id: newLessonId(), version: 1, title: emptyLessonText, summary: emptyLessonText, modelId: "", steps: [] };
}

export function StudyPage(props: StudyPageProps) {
  return <LessonConfirmProvider><StudyPageContent {...props} /></LessonConfirmProvider>;
}

function StudyPageContent({ route, navigate, exitRef, file, onFileSaved }: StudyPageProps) {
  const { language, t } = useLanguage();
  const confirm = useLessonConfirm();
  const [documents, setDocuments] = useState<Lesson[]>([]);
  const [unreadableCount, setUnreadableCount] = useState(0);
  const [pending, setPending] = useState<Lesson>();
  const [error, setError] = useState<"load" | "save" | "import">();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [exportingId, setExportingId] = useState<string>();
  const [exportFailed, setExportFailed] = useState(false);
  const exportBusy = useRef(false);
  const importBusy = useRef(false);
  const saveBusy = useRef(false);
  const exitBusy = useRef(false);
  const editorExit = useRef<StudyEditorExitHandle>(null);
  const draftRevision = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (file) return;
    let active = true;
    void getContent().then(async () => {
      if (!active) return;
      const result = await listStudyDocuments();
      if (!active) return;
      applyLibrary(result);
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
  useImperativeHandle(exitRef, () => ({ needsAttention: needsExitAttention, confirmExit }));

  function applyLibrary(result: Awaited<ReturnType<typeof listStudyDocuments>>) {
    setDocuments(result.documents);
    setUnreadableCount(result.invalidKeys.length);
    for (const key of result.invalidKeys) console.error("Saved study document could not be read", key);
  }

  async function update(next: Lesson, images?: LessonImages) {
    if (saveBusy.current) return false;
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
        setDocuments(current => previous ? current.map(lesson => lesson.id === saved.id ? saved : lesson) : [...current, saved]);
      }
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
    const next = newLesson();
    if (await update(next)) navigate(studyDocumentPath(next.id, isTauri()));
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
      setDocuments(current => previous ? current.map(item => item.id === importedLesson.id ? importedLesson : item) : [...current, importedLesson]);
      setError(undefined);
      return importedLesson;
    } catch (cause) {
      console.error("Lesson import failed", cause);
      setError("import");
    } finally { importBusy.current = false; setImporting(false); }
  }

  async function remove(lesson: Lesson) {
    if (!await confirm(t("lessons.confirmRemove"), t("lessons.remove"))) return;
    try {
      await removeLesson(lesson);
      setDocuments(current => current.filter(item => item.id !== lesson.id));
      setError(undefined);
    } catch (cause) {
      console.error("Lesson removal failed", cause);
      setError("save");
    }
  }

  function stageDraft(next: Lesson) {
    draftRevision.current++;
    setPending(next);
  }

  async function exportDocument(lesson: Lesson, catalog?: Catalog) {
    if (exportBusy.current) return;
    exportBusy.current = true;
    setExportingId(lesson.id);
    try {
      await exportLesson(lesson, language, catalog, activeFile?.images);
    } catch (cause) {
      console.error("Could not export the study file", cause);
      setExportFailed(true);
    } finally {
      exportBusy.current = false;
      setExportingId(undefined);
    }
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

  return <>
    {draft ? <StudyProjectWorkspace key={activeId} lesson={draft} fileImages={activeFile?.images} progressId={activeFile?.progress_id}
      onBack={leave} onToggleEditing={() => void toggleEditing()} exporting={exportingId !== undefined}
      onExport={catalog => void exportDocument(draft, catalog)}
      authoring={editing ? { saved: savedLesson, saving, saveFailed: error === "save", onSave: update, onDraftChange: stageDraft, exitRef: editorExit } : undefined} />
      : activeId ? <LessonScreen mode={editing ? "edit" : "view"}>
          <h1 ref={title} tabIndex={-1}>{t("module.lessons")}</h1>
          <p role={loading ? "status" : "alert"}>{t(loading ? "study.loading" : error === "load" ? "study.loadError" : "lessons.notFound")}</p>
          <button className="lesson-button" onClick={() => navigate("/study")}>{t("study.library")}</button>
        </LessonScreen> : <main className="study-library-screen">
        <StudyLibrary documents={documents} loading={loading} importing={importing} titleRef={title} dragging={dragging} onDraggingChange={setDragging}
          error={error ? t(error === "load" ? "study.loadError" : error === "import" ? "study.importError" : "lessons.saveError")
            : libraryWarning || undefined}
          saving={saving} onCreate={create} onImport={importFile} onStart={lesson => navigate(studyDocumentPath(lesson.id))}
          exportingId={exportingId} onExport={lesson => void exportDocument(lesson)} onRemove={remove} />
      </main>}
    {!activeId && dragging && <div className="study-library-drop-overlay" role="status">
      <span className="study-import-symbol" aria-hidden="true"><StudyImportIcon /></span><strong>{t(importing ? "study.importing" : loading ? "study.loading" : "study.dropToImport")}</strong><span>{t("lessons.importFileHint", { extension: studyFileExtension })}</span>
    </div>}
    {exportFailed && <AlertCard title={t("lessons.exportShort")} message={t("lessons.exportError")}
      onCancel={() => setExportFailed(false)} actions={[{ label: t("lessons.closeFileAlert"), onClick: () => setExportFailed(false) }]} />}
  </>;
}
