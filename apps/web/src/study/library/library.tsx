import type { Lesson } from "../shared/contract";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { useLanguage } from "../../shared/i18n";
import { LineIcon } from "../../shared/ui/icons";
import { AlertCard } from "../../shared/ui/alert-card";
import { LessonCoverMedia } from "../shared/media/cover";
import { lessonText, lessonLanguageTag, lessonDisplayLocale, studyFileExtension } from "../shared/contract";
import { lessonPlainText } from "../shared/rich-text";
const searchable = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");

type TrashedLesson = Lesson & { daysLeft: number };

export function StudyImportIcon() {
  return <svg width="24" height="28" viewBox="0 0 24 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H5a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9z" /><path d="M14 2v7h7M12 13v8m-3-3 3 3 3-3" />
  </svg>;
}

export function StudyLibrary({ documents, cloudOnly, onDownload, trash, loading, saving, importing, error, titleRef, dragging, onDraggingChange, onCreate, onImport, onStart, exportingId, onExport, cloudButton, onRemove }: {
  documents: Lesson[]; cloudOnly?: ReadonlySet<string>; onDownload?: (lesson: Lesson) => void;
  trash?: { lessons: TrashedLesson[]; onRestore: (lesson: Lesson) => Promise<boolean>; onPurge: (lesson: Lesson) => void }; loading: boolean; saving: boolean; importing: boolean; error?: string; titleRef: Ref<HTMLHeadingElement>;
  dragging: boolean; onDraggingChange: (dragging: boolean) => void;
  onCreate: () => void; onImport: (file: File) => Promise<Lesson | undefined>; onStart: (lesson: Lesson) => void;
  exportingId?: string; onExport: (lesson: Lesson) => void;
  cloudButton?: (lesson: Lesson) => ReactNode;
  onRemove: (lesson: Lesson) => void;
}) {
  const { language, t } = useLanguage();
  const importLabel = t("study.import");
  const picker = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [trashOpen, setTrashOpen] = useState(false);
  const [fileError, setFileError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = loading || saving || importing;
  const locale = lessonDisplayLocale(language);
  const lessonTitle = (lesson: Lesson) => lessonText(lesson.title, locale.language, locale.fallback) || t("lessons.untitled");
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  const listed: (Lesson & Partial<TrashedLesson>)[] = trashOpen ? trash!.lessons : documents;
  const matching = listed.filter(lesson => {
    if (!terms.length) return true;
    const content = searchable([lesson.title.vi, lesson.title.en, lesson.author ?? "", lessonPlainText(lesson.summary, "vi"), lessonPlainText(lesson.summary, "en"),
      lessonTitle(lesson)].join(" "));
    return terms.every(term => content.includes(term));
  }).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  async function receiveFiles(files: File[]) {
    if (busy) return;
    setNotice("");
    if (files.length !== 1 || !files[0]?.name.toLowerCase().endsWith(studyFileExtension)) {
      setFileError(t("study.importFileError"));
      return;
    }
    setFileError("");
    const lesson = await onImport(files[0]!);
    if (lesson) {
      setQuery("");
      setTrashOpen(false);
      setNotice(t("lessons.imported", { name: lessonTitle(lesson) }));
    }
  }
  async function restore(lesson: Lesson) {
    setNotice("");
    if (await trash!.onRestore(lesson)) setNotice(t("study.trash.restored", { name: lessonTitle(lesson) }));
  }
  const dropFiles = useEffectEvent((files: File[]) => { void receiveFiles(files); });
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth++;
      onDraggingChange(true);
    };
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) onDraggingChange(false);
    };
    const reset = () => { depth = 0; onDraggingChange(false); };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      reset();
      dropFiles(Array.from(event.dataTransfer!.files));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("blur", reset);
    window.addEventListener("dragend", reset);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("blur", reset);
      window.removeEventListener("dragend", reset);
      onDraggingChange(false);
    };
  }, []);

  return <section className="study-library-page" aria-labelledby="study-library-title" data-dragging={dragging}>
    <header className="study-library-header">
      <div className="study-library-intro">
        <h1 id="study-library-title" ref={titleRef} tabIndex={-1}>{t("study.library")}</h1>
        <div className="study-library-actions">
          <button type="button" className="lesson-button lesson-primary" disabled={busy} onClick={onCreate}>
            <span aria-hidden="true">+</span>{t("lessons.create")}
          </button>
        </div>
      </div>
      <button type="button" className="study-import-zone" disabled={busy} onClick={() => picker.current?.click()} aria-label={importLabel}>
        <span className="study-import-file-icon" aria-hidden="true">
          <StudyImportIcon />
        </span>
        <span><strong>{importing ? t("study.importing") : importLabel}</strong><small>{studyFileExtension} · {t("lessons.dropOrChoose")}</small></span>
        <span className="study-import-open" aria-hidden="true"><LineIcon name="arrow-small-right" size={18} /></span>
      </button>
      <input ref={picker} className="sr-only" type="file" accept={studyFileExtension} disabled={busy} tabIndex={-1}
        aria-label={importLabel} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void receiveFiles(files);
        }} />
    </header>
    <div className="study-library-toolbar">
      <div className="study-library-count"><h2>{t(trashOpen ? "study.trash" : "study.documents")}</h2><span>{t("study.count", { count: matching.length })}</span>
        {trash && (trashOpen || trash.lessons.length > 0) && <button type="button" className="lesson-button" onClick={() => { setNotice(""); setTrashOpen(!trashOpen); }}>
          {trashOpen ? t("study.trash.close") : t("study.trash.open", { count: trash.lessons.length })}</button>}
      </div>
      <label className="study-library-search">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
        <span className="sr-only">{t("study.search")}</span>
        <input type="search" value={query} placeholder={t("study.search")} onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    {fileError && <AlertCard title={language === "vi" ? "Thông báo" : "Notice"} message={fileError}
      onCancel={() => setFileError("")} actions={[{ label: language === "vi" ? "Đóng" : "Close", onClick: () => setFileError("") }]} />}
    {error && !fileError && <p className="study-library-error" role="alert"><LineIcon name="alert-circle" size={18} /><span>{error}</span></p>}
    <div className="study-library-status" role="status" aria-live="polite">
      {importing ? <><progress aria-label={t("study.importing")} />{t("study.importing")}</> : notice}
    </div>
    {loading ? <p role="status">{t("study.loading")}</p> : !matching.length ? <div className="study-library-empty" role="status">
      {!trashOpen && !documents.length && <span className="study-import-symbol" aria-hidden="true"><StudyImportIcon /></span>}
      <h3>{t(listed.length ? "study.noMatches" : trashOpen ? "study.trash.empty" : "study.empty")}</h3>
      <p>{t(listed.length ? "study.searchHint" : trashOpen ? "study.trash.hint" : "study.emptyHint")}</p>
      {terms.length > 0 && <button type="button" className="lesson-button" onClick={() => setQuery("")}>{t("lessons.clearSearch")}</button>}
    </div> : <ul className="study-library">
      {matching.map(lesson => {
        const name = lessonTitle(lesson);
        const schoolName = lesson.schoolName?.trim();
        const trashed = lesson.daysLeft !== undefined;
        const badge = trashed ? t("study.trash.daysLeft", { count: lesson.daysLeft! }) : cloudOnly?.has(lesson.id) ? t("study.cloud.only") : undefined;
        const removeLabel = t(trashed ? "study.trash.purge" : "lessons.remove");
        const exportLabel = t("lessons.export", { extension: studyFileExtension });
        return <li className="study-card" key={lesson.id}>
          <LessonCoverMedia variant="card" lesson={lesson} coverOverlay={badge ? <span className="study-card-language">{badge}</span> : <>
            <span className="study-card-language"><span className="sr-only">{t("language.selector.label")}: </span>{lessonLanguageTag(lesson).toUpperCase()}</span>
          </>} />
          <div className="study-card-content">
            <h3>{name}</h3>
            {schoolName && <div className="lesson-school">{schoolName}</div>}
            <div className="study-card-actions">
              {trashed ? <button type="button" className="lesson-button lesson-primary" disabled={busy} onClick={() => void restore(lesson)}>{t("study.trash.restore")}</button>
                : badge ? <button type="button" className="lesson-button lesson-primary study-card-download" disabled={busy} onClick={() => onDownload?.(lesson)}>{t("study.cloud.download")}<LineIcon name="arrow-small-right" /></button> : <>
              <button type="button" className="lesson-button lesson-primary" disabled={busy} onClick={() => onStart(lesson)}>{t("lessons.start")}<LineIcon name="arrow-small-right" /></button>
              <button type="button" className="controls-info study-card-export" aria-label={exportLabel} title={exportLabel}
                disabled={busy || exportingId !== undefined} aria-busy={exportingId === lesson.id} onClick={() => onExport(lesson)}>
                <LineIcon name="arrow-small-right" />
              </button>
              {cloudButton?.(lesson)}
              </>}
              <button type="button" className="controls-info study-card-delete" aria-label={removeLabel} title={`${removeLabel}: ${name}`} disabled={busy} onClick={() => trashed ? trash!.onPurge(lesson) : onRemove(lesson)}><LineIcon name="close-small" /></button>
            </div>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
