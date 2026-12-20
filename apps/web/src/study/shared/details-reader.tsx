import type { StudyWorkspaceVariant } from "./workspace";
import type { ReactNode, Ref } from "react";
import { useLanguage } from "../../shared/preferences/i18n";
import type { Lesson } from "./contract";
import { LessonCoverMedia } from "./cover";
import { LessonDetailsContent } from "./details-content";
import { useLessonImages } from "./image-context";
import { lessonTextLanguage } from "./locale";
import type { LessonLocale } from "./locale";
import { lessonHtml } from "./rich-text";

export function LessonReaderDetails({ variant = "lesson", lesson, locale: { language, fallback }, title, headingRef, ref, actions }: {
  variant?: StudyWorkspaceVariant;
  lesson: Lesson;
  locale: LessonLocale;
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  ref?: Ref<HTMLDivElement>;
  actions: ReactNode;
}) {
  const { language: interfaceLanguage, t } = useLanguage();
  const { urls } = useLessonImages();
  const schoolName = lesson.schoolName?.trim();
  const titleLanguage = lessonTextLanguage(lesson.title, language, fallback);
  const summaryLanguage = lessonTextLanguage(lesson.summary, language, fallback);

  return <LessonDetailsContent variant={variant} mode="read" ref={ref}
    media={<LessonCoverMedia studyVariant={variant} variant="details" lesson={lesson} />}
    title={<h2 id={`${variant}-details-title`} ref={headingRef} tabIndex={-1}
      lang={lesson.title[titleLanguage].trim() ? titleLanguage : interfaceLanguage}>{title}</h2>}
    school={schoolName && <div className={`${variant}-school-fields`}>
      <p className={`${variant}-school ${variant}-details-value`}>{schoolName}</p>
    </div>}
    author={<div className={`${variant}-details-read-field`}>
      <p className={`${variant}-reader-author ${variant}-details-value`}>{t("lessons.author")}: {lesson.author?.trim() || t("lessons.authorUnknown")}</p>
    </div>}
    summary={<div className={`${variant}-details-read-field`}>
      {lesson.summary[summaryLanguage].trim()
        ? <div className={`${variant}-reader-summary ${variant}-rich-content`} lang={summaryLanguage}
          dangerouslySetInnerHTML={{ __html: lessonHtml(lesson.summary, summaryLanguage, urls, false) }} />
        : <p className={`${variant}-reader-summary`}>{t("lessons.noDescription")}</p>}
    </div>}
    actions={actions} />;
}
