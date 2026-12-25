import type { Lesson } from "../contract";
import { translateMessage, useLanguage } from "../../../shared/i18n";
import type { Language } from "../../../shared/i18n";
import { LessonCoverMedia } from "../media/cover";
import { LessonDetailsContent } from "./details-content";
import type { LessonImageField, LessonMediaPatch } from "../media/image-crop";
import { editorHtml, plainLessonHtml } from "../rich-text";
import { LessonImageEditor } from "../media/cover-editor";
import type { LessonImageUpload } from "../media/cover-upload";

const languageOptions = {
  both: "lessons.languagesBoth",
  vi: "lessons.languagesVi",
  en: "lessons.languagesEn",
} as const;

export function LessonDetails({ lesson, language, onChange, imageUpload, imageActionsDisabled, onChooseImage }: {

  lesson: Lesson;
  language: Language;
  onChange: (patch: LessonMediaPatch & Partial<Pick<Lesson, "title" | "schoolName" | "author" | "summary" | "languages">>) => void;
  imageUpload?: LessonImageUpload;
  imageActionsDisabled: boolean;
  onChooseImage: (field: LessonImageField, file: File) => void;
}) {
  const { t } = useLanguage();
  const languageChoice = lesson.languages?.[1] ? "both" : lesson.languages?.[0] ?? "both";
  const titleLabel = translateMessage("lessons.title", language);
  const summary = lesson.summary.html?.includes(language)
    ? plainLessonHtml(editorHtml(lesson.summary, language)) : lesson.summary[language];
  const imageProps = { lesson, upload: imageUpload, disabled: imageActionsDisabled, onFile: onChooseImage, onChange };

  return <LessonDetailsContent mode="edit"
    media={<LessonCoverMedia variant="edit" renderEditor={field => <LessonImageEditor field={field} {...imageProps} />} />}
    title={<label htmlFor="lesson-write-title" lang={language}>{titleLabel}
      <input id="lesson-write-title" className="lesson-write-title" value={lesson.title[language]}
        placeholder={titleLabel} lang={language}
        onChange={event => onChange({ title: { ...lesson.title, [language]: event.target.value } })} />
    </label>}
    school={<fieldset className="lesson-school-fields">
      <legend id="lesson-school-label">{t("lessons.school")}</legend>
      <input id="lesson-school-name" type="text" aria-labelledby="lesson-school-label" value={lesson.schoolName ?? ""}
        onChange={event => onChange({ schoolName: event.target.value || undefined })} />
    </fieldset>}
    author={<label htmlFor="lesson-author">{t("lessons.author")}
      <input id="lesson-author" type="text" value={lesson.author ?? ""}
        onChange={event => onChange({ author: event.target.value || undefined })} />
    </label>}
    summary={<label htmlFor="lesson-write-summary" lang={language}>{translateMessage("lessons.summary", language)}
      <textarea id="lesson-write-summary" rows={4} lang={language} value={summary} onChange={event => {
        const html = lesson.summary.html?.filter(locale => locale !== language);
        onChange({ summary: { ...lesson.summary, [language]: event.target.value, html: html?.length ? html : undefined } });
      }} />
    </label>}
    languages={<div className="lesson-language-selector" id="lesson-language-select" role="group" aria-label={t("lessons.languages")}>
      <span className="lesson-details-label">{t("lessons.languages")}</span>
      <div className="lesson-language-options">
        {(["both", "vi", "en"] as const).map(option => <button key={option} type="button" className="lesson-button"
          aria-pressed={languageChoice === option} onClick={() => onChange({ languages: option === "both" ? ["vi", "en"] : [option] })}>
          {t(languageOptions[option])}
        </button>)}
      </div>
    </div>} />;
}
