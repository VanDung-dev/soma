import { translateMessage, useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import type { Lesson } from "../shared/contract";
import { LessonCoverMedia } from "../shared/cover";
import { LessonDetailsContent } from "../shared/details";
import type { LessonImageField } from "../shared/image-crop";
import { editorHtml, plainLessonHtml } from "../../study/rich-text";
import { LessonImageEditor } from "./cover-editor";
import type { LessonImageUpload } from "./cover-upload";

const languageOptions = {
  both: "lessons.languagesBoth",
  vi: "lessons.languagesVi",
  en: "lessons.languagesEn",
} as const;

export function LessonDetails({ lesson, language, onChange, imageUpload, imageActionsDisabled, onChooseImage }: {
  lesson: Lesson;
  language: Language;
  onChange: (patch: Partial<Lesson>) => void;
  imageUpload?: LessonImageUpload;
  imageActionsDisabled: boolean;
  onChooseImage: (field: LessonImageField, file: File) => void;
}) {
  const { t } = useLanguage();
  const languageChoice = lesson.languages?.[1] ? "both" : lesson.languages?.[0] ?? "both";
  const titleLabel = translateMessage("quiz.title", language);
  const summary = lesson.summary.html?.includes(language)
    ? plainLessonHtml(editorHtml(lesson.summary, language)) : lesson.summary[language];
  const imageProps = { lesson, upload: imageUpload, disabled: imageActionsDisabled, onFile: onChooseImage, onChange };

  return <LessonDetailsContent mode="edit"
    media={<LessonCoverMedia variant="edit" renderEditor={field => <LessonImageEditor field={field} {...imageProps} />} />}
    title={<label htmlFor="quiz-write-title" lang={language}>{titleLabel}
      <input id="quiz-write-title" className="quiz-write-title" value={lesson.title[language]}
        placeholder={titleLabel} lang={language}
        onChange={event => onChange({ title: { ...lesson.title, [language]: event.target.value } })} />
    </label>}
    school={<fieldset className="quiz-school-fields">
      <legend id="quiz-school-label">{t("lessons.school")}</legend>
      <input id="quiz-school-name" type="text" aria-labelledby="quiz-school-label" value={lesson.schoolName ?? ""}
        onChange={event => onChange({ schoolName: event.target.value || undefined })} />
    </fieldset>}
    author={<label htmlFor="quiz-author">{t("lessons.author")}
      <input id="quiz-author" type="text" value={lesson.author ?? ""}
        onChange={event => onChange({ author: event.target.value || undefined })} />
    </label>}
    summary={<label htmlFor="quiz-write-summary" lang={language}>{translateMessage("lessons.summary", language)}
      <textarea id="quiz-write-summary" rows={4} lang={language} value={summary} onChange={event => {
        const html = lesson.summary.html?.filter(locale => locale !== language);
        onChange({ summary: { ...lesson.summary, [language]: event.target.value, html: html?.length ? html : undefined } });
      }} />
    </label>}
    languages={<div className="quiz-language-selector" id="quiz-language-select" role="group" aria-label={t("lessons.languages")}>
      <span className="quiz-details-label">{t("lessons.languages")}</span>
      <div className="quiz-language-options">
        {(["both", "vi", "en"] as const).map(option => <button key={option} type="button" className="quiz-button"
          aria-pressed={languageChoice === option} onClick={() => onChange({ languages: option === "both" ? ["vi", "en"] : [option] })}>
          {t(languageOptions[option])}
        </button>)}
      </div>
    </div>} />;
}
