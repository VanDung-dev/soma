import type { StudyWorkspaceVariant } from "./workspace";
import type { ReactNode, Ref } from "react";

export function LessonDetailsContent({ variant = "lesson", mode, media, title, school, author, summary, languages, actions, ref }: {
  variant?: StudyWorkspaceVariant;
  mode: "edit" | "read";
  media: ReactNode;
  title: ReactNode;
  school: ReactNode;
  author: ReactNode;
  summary: ReactNode;
  languages?: ReactNode;
  actions?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  const className = mode === "edit" ? `${variant}-details-form` : `information-content ${variant}-reader-body`;
  return <div ref={ref} className={`${variant}-details-content ${className}`}>
    {media}
    {title}
    {school}
    {author}
    {summary}
    {languages}
    {actions}
  </div>;
}
