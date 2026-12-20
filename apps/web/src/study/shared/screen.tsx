import type { StudyWorkspaceVariant } from "./workspace";
import type { ReactNode } from "react";

export type LessonWorkspaceMode = "edit" | "view";

export function LessonScreen({ variant = "lesson", mode, children }: { variant?: StudyWorkspaceVariant; mode: LessonWorkspaceMode; children: ReactNode }) {
  return <main className={variant === "quiz" ? "quiz-screen" : "lessons-screen"} data-editor={mode === "edit"}
    data-player={mode === "view"}>{children}</main>;
}
