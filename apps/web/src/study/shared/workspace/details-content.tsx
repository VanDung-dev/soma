import type { ReactNode, Ref } from "react";

export function LessonDetailsContent({ mode, media, title, school, author, summary, languages, actions, ref }: {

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
  const className = mode === "edit" ? `lesson-details-form` : `information-content lesson-reader-body`;
  return <div ref={ref} className={`lesson-details-content ${className}`}>
    {media}
    {title}
    {school}
    {author}
    {summary}
    {languages}
    {actions}
  </div>;
}
