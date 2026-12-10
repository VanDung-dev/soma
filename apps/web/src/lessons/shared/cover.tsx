import type { ReactNode } from "react";
import { useLanguage } from "../../i18n";
import type { Lesson } from "../../study/contract";
import { LessonCroppedImage, lessonMediaFields } from "./image-crop";
import type { LessonImageField } from "./image-crop";
import { useLessonImageUrl } from "../../study/image-context";
import "./cover.css";

export function useLessonMedia(lesson: Lesson, field: LessonImageField) {
  const { cropField, frameAspect } = lessonMediaFields[field];
  const path = lesson[field];
  const url = useLessonImageUrl(lesson.id, path);
  return { field, path, url, crop: lesson[cropField], cropField, frameAspect };
}

export function LessonMediaFrame({ media, alt, editing, children }: {
  media: ReturnType<typeof useLessonMedia>;
  alt: string;
  editing?: boolean;
  children?: ReactNode;
}) {
  const { field, url, crop, frameAspect } = media;
  const logo = field === "schoolLogo";
  const Frame = logo && !editing ? "span" : "div";
  const className = logo ? (editing ? "lesson-logo-preview" : "lesson-school-logo") : "lesson-cover";
  return <Frame className={className} style={{ aspectRatio: frameAspect }}>
    {url && <LessonCroppedImage src={url} alt={alt} crop={crop} frameAspect={frameAspect} />}
    {children}
  </Frame>;
}

export function LessonCoverMedia(props:
  | { variant: "details" | "card"; lesson: Lesson }
  | { variant: "edit"; renderEditor: (field: LessonImageField) => ReactNode },
) {
  return <div className={props.variant === "card" ? "lesson-card-media" : "lesson-details-cover"}>
    {props.variant === "edit" ? <>{props.renderEditor("cover")}{props.renderEditor("schoolLogo")}</>
      : <LessonStoredMedia lesson={props.lesson} />}
  </div>;
}

function LessonStoredMedia({ lesson }: { lesson: Lesson }) {
  const { t } = useLanguage();
  const cover = useLessonMedia(lesson, "cover");
  const logo = useLessonMedia(lesson, "schoolLogo");
  return <>
    <LessonMediaFrame media={cover} alt="" />
    {logo.url && <LessonMediaFrame media={logo} alt={lesson.schoolName?.trim() ? "" : t("lessons.schoolLogo")} />}
  </>;
}
