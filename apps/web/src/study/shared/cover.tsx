import type { StudyWorkspaceVariant } from "./workspace";
import type { ReactNode } from "react";
import { useLanguage } from "../../shared/preferences/i18n";
import type { Lesson } from "./contract";
import { LessonCroppedImage, lessonMediaFields } from "./image-crop";
import type { LessonImageField } from "./image-crop";
import { useLessonImageUrl } from "./image-context";
import "./cover.css";

export function useLessonMedia(lesson: Lesson, field: LessonImageField) {
  const { cropField, frameAspect } = lessonMediaFields[field];
  const path = lesson[field];
  const url = useLessonImageUrl(lesson.id, path);
  return { field, path, url, crop: lesson[cropField], cropField, frameAspect };
}

export function LessonMediaFrame({ variant = "lesson", media, alt, editing, children }: {
  variant?: StudyWorkspaceVariant;
  media: ReturnType<typeof useLessonMedia>;
  alt: string;
  editing?: boolean;
  children?: ReactNode;
}) {
  const { field, url, crop, frameAspect } = media;
  const logo = field === "schoolLogo";
  const Frame = logo && !editing ? "span" : "div";
  const className = logo ? (editing ? `${variant}-logo-preview` : `${variant}-school-logo`) : `${variant}-cover`;
  return <Frame className={className} style={{ aspectRatio: frameAspect }}>
    {url && <LessonCroppedImage variant={variant} src={url} alt={alt} crop={crop} frameAspect={frameAspect} />}
    {children}
  </Frame>;
}

export function LessonCoverMedia(props:
  ({ variant: "details" | "card"; lesson: Lesson }
  | { variant: "edit"; renderEditor: (field: LessonImageField) => ReactNode }) & { studyVariant?: StudyWorkspaceVariant },
) {
  const variant = props.studyVariant ?? "lesson";
  return <div className={props.variant === "card" ? `${variant}-card-media` : `${variant}-details-cover`}>
    {props.variant === "edit" ? <>{props.renderEditor("cover")}{props.renderEditor("schoolLogo")}</>
      : <LessonStoredMedia variant={variant} lesson={props.lesson} />}
  </div>;
}

function LessonStoredMedia({ variant = "lesson", lesson }: { variant?: StudyWorkspaceVariant; lesson: Lesson }) {
  const { t } = useLanguage();
  const cover = useLessonMedia(lesson, "cover");
  const logo = useLessonMedia(lesson, "schoolLogo");
  return <>
    <LessonMediaFrame variant={variant} media={cover} alt="" />
    {logo.url && <LessonMediaFrame variant={variant} media={logo} alt={lesson.schoolName?.trim() ? "" : t("lessons.schoolLogo")} />}
  </>;
}
