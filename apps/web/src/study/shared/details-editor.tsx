import type { StudyWorkspaceVariant } from "./workspace";
import { translateMessage, useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import type { Lesson } from "./contract";
import { LessonCoverMedia } from "./cover";
import { LessonDetailsContent } from "./details-content";
import type { LessonImageField, LessonMediaPatch } from "./image-crop";
import { editorHtml, plainLessonHtml } from "./rich-text";
import { LessonImageEditor } from "./cover-editor";
import type { LessonImageUpload } from "./cover-upload";

const languageOptions = {
  both: "lessons.languagesBoth",
  vi: "lessons.languagesVi",
  en: "lessons.languagesEn",
} as const;

export function LessonDetails({ variant = "lesson", lesson, language, onChange, imageUpload, imageActionsDisabled, onChooseImage }: {
  variant?: StudyWorkspaceVariant;
  lesson: Lesson;
  language: Language;
  onChange: (patch: LessonMediaPatch & Partial<Pick<Lesson, "title" | "schoolName" | "author" | "summary" | "languages">>) => void;
  imageUpload?: LessonImageUpload;
  imageActionsDisabled: boolean;
  onChooseImage: (field: LessonImageField, file: File) => void;
}) {
  const { t } = useLanguage();
  const languageChoice = lesson.languages?.[1] ? "both" : lesson.languages?.[0] ?? "both";
  const titleLabel = translateMessage(variant === "quiz" ? "quiz.title" : "lessons.title", language);
  const summary = lesson.summary.html?.includes(language)
    ? plainLessonHtml(editorHtml(lesson.summary, language)) : lesson.summary[language];
  const imageProps = { lesson, upload: imageUpload, disabled: imageActionsDisabled, onFile: onChooseImage, onChange };

  return <LessonDetailsContent variant={variant} mode="edit"
    media={<LessonCoverMedia studyVariant={variant} variant="edit" renderEditor={field => <LessonImageEditor variant={variant} field={field} {...imageProps} />} />}
    title={<label htmlFor={`${variant}-write-title`} lang={language}>{titleLabel}
      <input id={`${variant}-write-title`} className={`${variant}-write-title`} value={lesson.title[language]}
        placeholder={titleLabel} lang={language}
        onChange={event => onChange({ title: { ...lesson.title, [language]: event.target.value } })} />
    </label>}
    school={<fieldset className={`${variant}-school-fields`}>
      <legend id={`${variant}-school-label`}>{t("lessons.school")}</legend>
      <input id={`${variant}-school-name`} type="text" aria-labelledby={`${variant}-school-label`} value={lesson.schoolName ?? ""}
        onChange={event => onChange({ schoolName: event.target.value || undefined })} />
    </fieldset>}
    author={<label htmlFor={`${variant}-author`}>{t("lessons.author")}
      <input id={`${variant}-author`} type="text" value={lesson.author ?? ""}
        onChange={event => onChange({ author: event.target.value || undefined })} />
    </label>}
    summary={<label htmlFor={`${variant}-write-summary`} lang={language}>{translateMessage("lessons.summary", language)}
      <textarea id={`${variant}-write-summary`} rows={4} lang={language} value={summary} onChange={event => {
        const html = lesson.summary.html?.filter(locale => locale !== language);
        onChange({ summary: { ...lesson.summary, [language]: event.target.value, html: html?.length ? html : undefined } });
      }} />
    </label>}
    languages={<div className={`${variant}-language-selector`} id={`${variant}-language-select`} role="group" aria-label={t("lessons.languages")}>
      <span className={`${variant}-details-label`}>{t("lessons.languages")}</span>
      <div className={`${variant}-language-options`}>
        {(["both", "vi", "en"] as const).map(option => <button key={option} type="button" className={`${variant}-button`}
          aria-pressed={languageChoice === option} onClick={() => onChange({ languages: option === "both" ? ["vi", "en"] : [option] })}>
          {t(languageOptions[option])}
        </button>)}
      </div>
    </div>} />;
}
