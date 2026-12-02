import type { ReactNode } from "react";

export type LessonScreenMode = "library" | "edit" | "preview" | "view";
export type LessonWorkspaceMode = Exclude<LessonScreenMode, "library">;
export type LessonReaderMode = Exclude<LessonWorkspaceMode, "edit">;

export function LessonScreen({ mode, children }: { mode: LessonScreenMode; children: ReactNode }) {
  return <main className="lessons-screen" data-library={mode === "library"} data-editor={mode === "edit"}
    data-player={mode === "preview" || mode === "view"}>{children}</main>;
}
