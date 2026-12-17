import type { StudyWorkspaceVariant } from "./workspace";
import type { ReactNode } from "react";

export type LessonScreenMode = "library" | "edit" | "view";
export type LessonWorkspaceMode = Exclude<LessonScreenMode, "library">;

export function LessonScreen({ variant = "lesson", mode, children }: { variant?: StudyWorkspaceVariant; mode: LessonScreenMode; children: ReactNode }) {
  return <main className={variant === "quiz" ? "quiz-screen" : "lessons-screen"} data-library={mode === "library"} data-editor={mode === "edit"}
    data-player={mode === "view"}>{children}</main>;
}
