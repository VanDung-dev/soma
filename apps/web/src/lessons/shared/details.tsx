import type { ReactNode, Ref } from "react";
import { translateMessage, useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import type { Lesson } from "./contract";
import { LessonCoverMedia } from "./cover";
import { useLessonImages } from "./image-context";
import { lessonHtml, lessonPlainText } from "./rich-text";

const languageOptions = {
  both: "lessons.languagesBoth",
  vi: "lessons.languagesVi",
  en: "lessons.languagesEn",
} as const;

type DetailsProps = { lesson: Lesson; language: Language } & (
  { mode: "edit"; media: ReactNode; onChange: (patch: Partial<Lesson>) => void }
  | { mode: "read"; title: string; fallback: boolean; headingRef: Ref<HTMLHeadingElement>; ref?: Ref<HTMLDivElement>; actions: ReactNode }
);

export function LessonDetailsContent(props: DetailsProps) {
  const { lesson, language } = props;
  const { language: uiLanguage, t } = useLanguage();
  const images = useLessonImages();
  const edit = props.mode === "edit" ? props : undefined;
  const read = props.mode === "read" ? props : undefined;
  const schoolName = lesson.schoolName?.trim();
  const languageChoice = lesson.languages?.[1] ? "both" : lesson.languages?.[0] ?? "both";
  const authorLabel = t("lessons.author");
  const otherLanguage = language === "vi" ? "en" : "vi";
  const titleLanguage = lesson.title[language].trim() ? language
    : read?.fallback && lesson.title[otherLanguage].trim() ? otherLanguage : uiLanguage;
  const summaryLanguage = read?.fallback && !lesson.summary[language].trim() ? otherLanguage : language;
  const summary = edit && lesson.summary.html?.includes(language)
    ? lessonPlainText({ vi: "", en: "", html: [language], [language]: lesson.summary[language] }, language)
    : lesson.summary[summaryLanguage];

  return <div ref={read?.ref} className={`lesson-details-content ${edit ? "lesson-details-form" : "information-content lesson-reader-body"}`}>
    <LessonCoverMedia lesson={lesson}>{edit?.media}</LessonCoverMedia>
    {edit ? <label htmlFor="lesson-write-title" lang={language}>{translateMessage("lessons.title", language)}
      <input id="lesson-write-title" className="lesson-write-title" value={lesson.title[language]}
        placeholder={translateMessage("lessons.title", language)} lang={language}
        onChange={event => edit.onChange({ title: { ...lesson.title, [language]: event.target.value } })} />
    </label> : <h2 id="lesson-details-title" ref={read?.headingRef} tabIndex={-1} lang={titleLanguage}>{read?.title}</h2>}
    {edit ? <fieldset className="lesson-school-fields">
      <legend id="lesson-school-label">{t("lessons.school")}</legend>
      <input id="lesson-school-name" type="text" aria-labelledby="lesson-school-label" value={lesson.schoolName ?? ""}
        onChange={event => edit.onChange({ schoolName: event.target.value || undefined })} />
    </fieldset> : schoolName && <div className="lesson-school-fields">
      <p className="lesson-school lesson-details-value">{schoolName}</p>
    </div>}
    {edit ? <label htmlFor="lesson-author">{authorLabel}
      <input id="lesson-author" type="text" value={lesson.author ?? ""}
        onChange={event => edit.onChange({ author: event.target.value || undefined })} />
    </label> : <div className="lesson-details-read-field">
      <p className="lesson-reader-author lesson-details-value">{authorLabel}: {lesson.author?.trim() || t("lessons.authorUnknown")}</p>
    </div>}
    {edit ? <label htmlFor="lesson-write-summary" lang={language}>{translateMessage("lessons.summary", language)}
      <textarea id="lesson-write-summary" rows={4} lang={language} value={summary} onChange={event => {
        const html = lesson.summary.html?.filter(locale => locale !== language);
        edit.onChange({ summary: { ...lesson.summary, [language]: event.target.value, html: html?.length ? html : undefined } });
      }} />
    </label> : <div className="lesson-details-read-field">
      {summary.trim()
        ? <div className="lesson-reader-summary lesson-rich-content" lang={summaryLanguage}
            dangerouslySetInnerHTML={{ __html: lessonHtml(lesson.summary, summaryLanguage, images.urls, false) }} />
        : <p className="lesson-reader-summary">{t("lessons.noDescription")}</p>}
    </div>}
    {edit && <div className="lesson-language-selector" id="lesson-language-select" role="group" aria-label={t("lessons.languages")}>
      <span className="lesson-details-label">{t("lessons.languages")}</span>
      <div className="lesson-language-options">
        {(["both", "vi", "en"] as const).map(option => <button key={option} type="button" className="lesson-button"
          aria-pressed={languageChoice === option} onClick={() => edit.onChange({ languages: option === "both" ? ["vi", "en"] : [option] })}>
          {t(languageOptions[option])}
        </button>)}
      </div>
    </div>}
    {read?.actions}
  </div>;
}
