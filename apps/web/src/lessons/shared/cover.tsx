import type { ReactNode } from "react";
import { useLanguage } from "../../i18n";
import type { Lesson } from "./contract";
import { LessonCroppedImage, lessonCoverAspect, lessonLogoAspect } from "./image-crop";
import { useLessonImageUrl } from "./image-context";

export function LessonCoverMedia({ lesson, className = "lesson-details-cover", children }: {
  lesson: Lesson;
  className?: string;
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  const cover = useLessonImageUrl(lesson.id, children ? undefined : lesson.cover);
  const logo = useLessonImageUrl(lesson.id, children ? undefined : lesson.schoolLogo);

  return <div className={className}>
    {children ?? <>
      <div className="lesson-cover">
        {cover && <LessonCroppedImage src={cover} alt="" crop={lesson.coverCrop} frameAspect={lessonCoverAspect} />}
      </div>
      {logo && <span className="lesson-school-logo">
        <LessonCroppedImage src={logo} alt={lesson.schoolName?.trim() ? "" : t("lessons.schoolLogo")}
          crop={lesson.schoolLogoCrop} frameAspect={lessonLogoAspect} />
      </span>}
    </>}
  </div>;
}
