import type { ReactNode, Ref } from "react";
import { useLanguage } from "../../i18n";
import type { Lesson } from "../../study/contract";
import { LessonCoverMedia } from "../shared/cover";
import { LessonDetailsContent } from "../shared/details";
import { useLessonImages } from "../../study/image-context";
import { lessonTextLanguage } from "../../study/locale";
import type { LessonLocale } from "../../study/locale";
import { lessonHtml } from "../../study/rich-text";

export function LessonReaderDetails({ lesson, locale: { language, fallback }, title, headingRef, ref, actions }: {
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

  return <LessonDetailsContent mode="read" ref={ref}
    media={<LessonCoverMedia variant="details" lesson={lesson} />}
    title={<h2 id="lesson-details-title" ref={headingRef} tabIndex={-1}
      lang={lesson.title[titleLanguage].trim() ? titleLanguage : interfaceLanguage}>{title}</h2>}
    school={schoolName && <div className="lesson-school-fields">
      <p className="lesson-school lesson-details-value">{schoolName}</p>
    </div>}
    author={<div className="lesson-details-read-field">
      <p className="lesson-reader-author lesson-details-value">{t("lessons.author")}: {lesson.author?.trim() || t("lessons.authorUnknown")}</p>
    </div>}
    summary={<div className="lesson-details-read-field">
      {lesson.summary[summaryLanguage].trim()
        ? <div className="lesson-reader-summary lesson-rich-content" lang={summaryLanguage}
          dangerouslySetInnerHTML={{ __html: lessonHtml(lesson.summary, summaryLanguage, urls, false) }} />
        : <p className="lesson-reader-summary">{t("lessons.noDescription")}</p>}
    </div>}
    actions={actions} />;
}
