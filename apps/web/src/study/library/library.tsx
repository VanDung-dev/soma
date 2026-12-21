import type { StudyDocumentKind, Lesson } from "../shared/contract";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Ref } from "react";
import { useLanguage } from "../../shared/i18n";
import { LineIcon } from "../../shared/ui/icons";
import { AlertCard } from "../../shared/ui/alert-card";
import { SettingsOptions } from "../../shared/ui/controls";
import { LessonCoverMedia } from "../shared/media/cover";
import { lessonText, lessonLanguageTag, studyDocumentVariant, lessonDisplayLocale, studyFileExtension, studyFileExtensions } from "../shared/contract";
import { lessonPlainText } from "../shared/rich-text";
import type { StudyFilter } from "../routes";

const libraryMessages = {
  lesson: {
    untitled: "lessons.untitled",
    kind: "study.lesson",
    start: "lessons.start",
  },
  quiz: {
    untitled: "quiz.untitled",
    kind: "module.quiz",
    start: "quiz.start",
  },
} as const;

const searchable = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");

export function StudyImportIcon() {
  return <svg width="24" height="28" viewBox="0 0 24 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H5a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9z" /><path d="M14 2v7h7M12 13v8m-3-3 3 3 3-3" />
  </svg>;
}

export function StudyLibrary({ initialFilter, documents, loading, saving, importing, error, titleRef, dragging, onDraggingChange, onCreate, onImport, onStart, exportingId, onExport, onRemove }: {
  initialFilter: StudyFilter;
  documents: Lesson[]; loading: boolean; saving: boolean; importing: boolean; error?: string; titleRef: Ref<HTMLHeadingElement>;
  dragging: boolean; onDraggingChange: (dragging: boolean) => void;
  onCreate: (variant: StudyDocumentKind) => void; onImport: (file: File) => Promise<Lesson | undefined>; onStart: (lesson: Lesson) => void;
  exportingId?: string; onExport: (lesson: Lesson) => void;
  onRemove: (lesson: Lesson) => void;
}) {
  const { language, t } = useLanguage();
  const importLabel = t("study.import");
  const picker = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<StudyFilter>(initialFilter);
  const [query, setQuery] = useState("");
  const [fileError, setFileError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = loading || saving || importing;
  const locale = lessonDisplayLocale(language);
  const lessonTitle = (lesson: Lesson) => lessonText(lesson.title, locale.language, locale.fallback) || t(libraryMessages[studyDocumentVariant(lesson)].untitled);
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  const matching = documents.filter(lesson => {
    if (filter !== "all" && studyDocumentVariant(lesson) !== filter) return false;
    if (!terms.length) return true;
    const content = searchable([lesson.title.vi, lesson.title.en, lesson.author ?? "", lessonPlainText(lesson.summary, "vi"), lessonPlainText(lesson.summary, "en"),
      lessonTitle(lesson)].join(" "));
    return terms.every(term => content.includes(term));
  });
  async function receiveFiles(files: File[]) {
    if (busy) return;
    setNotice("");
    if (files.length !== 1 || !studyFileExtensions.some(extension => files[0]!.name.toLowerCase().endsWith(extension))) {
      setFileError(t("study.importFileError"));
      return;
    }
    setFileError("");
    const lesson = await onImport(files[0]!);
    if (lesson) {
      setQuery("");
      const variant = studyDocumentVariant(lesson);
      setFilter(current => current === "all" ? current : variant);
      setNotice(t("lessons.imported", { name: lessonTitle(lesson) }));
    }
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
          <button type="button" className="lesson-button lesson-primary" disabled={busy} onClick={() => onCreate("lesson")}>
            <span aria-hidden="true">+</span>{t("lessons.create")}
          </button>
          <button type="button" className="lesson-button lesson-primary" disabled={busy} onClick={() => onCreate("quiz")}>
            <span aria-hidden="true">+</span>{t("quiz.create")}
          </button>
        </div>
      </div>
      <button type="button" className="study-import-zone" disabled={busy} onClick={() => picker.current?.click()} aria-label={importLabel}>
        <span className="study-import-file-icon" aria-hidden="true">
          <StudyImportIcon />
        </span>
        <span><strong>{importing ? t("study.importing") : importLabel}</strong><small>{studyFileExtensions.join(" / ")} · {t("lessons.dropOrChoose")}</small></span>
        <span className="study-import-open" aria-hidden="true"><LineIcon name="arrow-small-right" size={18} /></span>
      </button>
      <input ref={picker} className="sr-only" type="file" accept={studyFileExtensions.join(",")} disabled={busy} tabIndex={-1}
        aria-label={importLabel} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void receiveFiles(files);
        }} />
    </header>
    <div className="study-library-toolbar">
      <div className="study-library-count"><h2>{t("study.documents")}</h2><span>{t("study.count", { count: matching.length })}</span></div>
      <div className="study-library-filter">
        <SettingsOptions<StudyFilter> id="study-filter" label={t("study.filter")} value={filter} buttons hideLabel
          options={[["all", t("study.all")], ["lesson", t("module.lessons")], ["quiz", t("module.quiz")]]} onChange={setFilter} />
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
      <h3>{t(documents.length ? "study.noMatches" : "study.empty")}</h3>
      <p>{t(documents.length ? "study.searchHint" : "study.emptyHint")}</p>
      {terms.length > 0 && <button type="button" className="lesson-button" onClick={() => setQuery("")}>{t("lessons.clearSearch")}</button>}
      {documents.length > 0 && filter !== "all" && <button type="button" className="lesson-button" onClick={() => setFilter("all")}>{t("study.showAll")}</button>}
    </div> : <ul className="study-library">
      {matching.map(lesson => {
        const variant = studyDocumentVariant(lesson);
        const messages = libraryMessages[variant];
        const name = lessonTitle(lesson);
        const schoolName = lesson.schoolName?.trim();
        const exportLabel = t("lessons.export", { extension: studyFileExtension(variant) });
        return <li className="study-card" data-kind={variant} key={lesson.id}>
          <LessonCoverMedia studyVariant={variant} variant="card" lesson={lesson} coverOverlay={<>
            <span className="study-card-type">{t(messages.kind)}</span>
            <span className="study-card-language"><span className="sr-only">{t("language.selector.label")}: </span>{lessonLanguageTag(lesson).toUpperCase()}</span>
          </>} />
          <div className="study-card-content">
            <h3>{name}</h3>
            {schoolName && <div className="lesson-school">{schoolName}</div>}
            <div className="study-card-actions">
              <button type="button" className="lesson-button lesson-primary" disabled={busy} onClick={() => onStart(lesson)}>{t(messages.start)}<LineIcon name="arrow-small-right" /></button>
              <button type="button" className="controls-info study-card-export" aria-label={exportLabel} title={exportLabel}
                disabled={busy || exportingId !== undefined} aria-busy={exportingId === lesson.id} onClick={() => onExport(lesson)}>
                <LineIcon name="arrow-small-right" />
              </button>
              <button type="button" className="controls-info study-card-delete" aria-label={t("lessons.remove")} title={`${t("lessons.remove")}: ${name}`} disabled={busy} onClick={() => onRemove(lesson)}><LineIcon name="close-small" /></button>
            </div>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
