import type { StudyWorkspaceVariant } from "./workspace";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { useLanguage } from "../preferences/i18n";
import { LineIcon } from "../ui/icons";
import { AlertCard } from "../ui/alert-card";
import { LessonCoverMedia } from "./cover";
import type { Lesson } from "./contract";
import { lessonText } from "./contract";
import { lessonDisplayLocale } from "./locale";
import { studyFileExtension } from "./file-types";
import { lessonPlainText } from "./rich-text";

const libraryMessages = {
  lesson: {
    untitled: "lessons.untitled",
    title: "lessons.libraryTitle",
    create: "lessons.create",
    list: "lessons.yourLessons",
    count: "lessons.lessonCount",
    search: "lessons.searchLessons",
    loading: "lessons.loading",
    noMatches: "lessons.noLessonMatches",
    empty: "lessons.empty",
    emptyHint: "lessons.emptyHint",
    start: "lessons.start",
  },
  quiz: {
    untitled: "quiz.untitled",
    title: "quiz.library",
    create: "quiz.create",
    list: "quiz.yourQuizzes",
    count: "quiz.count",
    search: "quiz.search",
    loading: "quiz.loading",
    noMatches: "quiz.noMatches",
    empty: "quiz.empty",
    emptyHint: "quiz.emptyHint",
    start: "quiz.start",
  },
} as const;

const searchable = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");

export function LessonImportIcon() {
  return <svg width="24" height="28" viewBox="0 0 24 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H5a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9z" /><path d="M14 2v7h7M12 13v8m-3-3 3 3 3-3" />
  </svg>;
}

function renderLessonEmptyHint(text: string, extension: string): ReactNode {
  const parts = text.split(extension);
  if (parts.length <= 1) return text;
  return parts.reduce<ReactNode[]>((acc, part, index) => {
    if (index > 0) acc.push(<strong key={index}>{extension}</strong>);
    acc.push(part);
    return acc;
  }, []);
}

export function LessonLibrary<T extends Lesson>({ variant = "lesson", lessons, loading, saving, importing, error, titleRef, dragging, onDraggingChange, onCreate, onImport, onStart, exportingId, onExport, onRemove }: {
  variant?: StudyWorkspaceVariant;
  lessons: T[]; loading: boolean; saving: boolean; importing: boolean; error?: string; titleRef: Ref<HTMLHeadingElement>;
  dragging: boolean; onDraggingChange: (dragging: boolean) => void;
  onCreate: () => void; onImport: (file: File) => Promise<T | undefined>; onStart: (lesson: T) => void;
  exportingId?: string; onExport: (lesson: T) => void;
  onRemove: (lesson: T) => void;
}) {
  const { language, t } = useLanguage();
  const messages = libraryMessages[variant];
  const extension = studyFileExtension(variant);
  const importLabel = t("lessons.import", { extension });
  const exportLabel = t("lessons.export", { extension });
  const picker = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [fileError, setFileError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = loading || saving || importing;
  const locale = lessonDisplayLocale(language);
  const lessonTitle = (lesson: Lesson) => lessonText(lesson.title, locale.language, locale.fallback) || t(messages.untitled);
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  const matching = !terms.length ? lessons : lessons.filter(lesson => {
    const content = searchable([lesson.title.vi, lesson.title.en, lesson.author ?? "", lessonPlainText(lesson.summary, "vi"), lessonPlainText(lesson.summary, "en"),
      lessonTitle(lesson)].join(" "));
    return terms.every(term => content.includes(term));
  });
  async function receiveFiles(files: File[]) {
    if (busy) return;
    setNotice("");
    if (files.length !== 1 || !files[0]!.name.toLowerCase().endsWith(extension)) {
      setFileError(t("lessons.importFileError", { extension }));
      return;
    }
    setFileError("");
    const lesson = await onImport(files[0]!);
    if (lesson) {
      setQuery("");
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
    };
  }, []);

  return <section className={`${variant}-library-page`} aria-labelledby={`${variant}-library-title`} data-dragging={dragging}>
    <header className={`${variant}-library-header`}>
      <div className={`${variant}-library-intro`}>
        <h1 id={`${variant}-library-title`} ref={titleRef} tabIndex={-1}>{t(messages.title)}</h1>
        <div className={`${variant}-library-actions`}>
          <button type="button" className={`${variant}-button ${variant}-primary`} disabled={busy} onClick={onCreate}>
            <span aria-hidden="true">+</span>{t(messages.create)}
          </button>
        </div>
      </div>
      <button type="button" className={`${variant}-import-zone`} disabled={busy} onClick={() => picker.current?.click()} aria-label={importLabel}>
        <span className={`${variant}-import-file-icon`} aria-hidden="true">
          <LessonImportIcon />
        </span>
        <span><strong>{importing ? t("lessons.importing") : importLabel}</strong><small>{t("lessons.dropOrChoose")}</small></span>
        <span className={`${variant}-import-open`} aria-hidden="true"><LineIcon name="arrow-small-right" size={18} /></span>
      </button>
      <input ref={picker} className="sr-only" type="file" accept={extension} disabled={busy} tabIndex={-1}
        aria-label={importLabel} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void receiveFiles(files);
        }} />
    </header>
    <div className={`${variant}-library-toolbar`}>
      <div><h2>{t(messages.list)}</h2><span>{t(messages.count, { count: matching.length })}</span></div>
      <label className={`${variant}-library-search`}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
        <span className="sr-only">{t(messages.search)}</span>
        <input type="search" value={query} placeholder={t(messages.search)} onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    {fileError && <AlertCard title={language === "vi" ? "Thông báo" : "Notice"} message={fileError}
      onCancel={() => setFileError("")} actions={[{ label: language === "vi" ? "Đóng" : "Close", onClick: () => setFileError("") }]} />}
    {error && !fileError && <p className={`${variant}-library-error`} role="alert"><LineIcon name="alert-circle" size={18} /><span>{error}</span></p>}
    <div className={`${variant}-library-status`} role="status" aria-live="polite">
      {importing ? <><progress aria-label={t("lessons.importing")} />{t("lessons.importing")}</> : notice}
    </div>
    {loading ? <p role="status">{t(messages.loading)}</p> : !matching.length ? <div className={`${variant}-library-empty`} role="status">
      <h3>{t(lessons.length ? messages.noMatches : messages.empty)}</h3>
      <p>{lessons.length ? t("lessons.searchHint") : renderLessonEmptyHint(t(messages.emptyHint, { extension }), extension)}</p>
      {lessons.length > 0 && <button type="button" className={`${variant}-button`} onClick={() => setQuery("")}>{t("lessons.clearSearch")}</button>}
    </div> : <ul className={`${variant}-library`}>
      {matching.map(lesson => {
        const name = lessonTitle(lesson);
        const schoolName = lesson.schoolName?.trim();
        return <li className={`${variant}-card`} key={lesson.id}>
          <LessonCoverMedia studyVariant={variant} variant="card" lesson={lesson} />
          <div className={`${variant}-card-content`}>
            <h3>{name}</h3>
            {schoolName && <div className={`${variant}-school`}>{schoolName}</div>}
            <div className={`${variant}-card-actions`}>
              <button type="button" className={`${variant}-button ${variant}-primary`} onClick={() => onStart(lesson)}>{t(messages.start)}<LineIcon name="arrow-small-right" /></button>
              <button type="button" className="controls-info study-card-export" aria-label={exportLabel} title={exportLabel}
                disabled={exportingId !== undefined} aria-busy={exportingId === lesson.id} onClick={() => onExport(lesson)}>
                <LineIcon name="arrow-small-right" />
              </button>
              <button type="button" className={`controls-info ${variant}-card-delete`} aria-label={t("lessons.remove")} title={`${t("lessons.remove")}: ${name}`} onClick={() => onRemove(lesson)}><LineIcon name="close-small" /></button>
            </div>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
