import type { ReactNode } from "react";

export type LessonWorkspaceMode = "edit" | "view";

export function LessonScreen({ mode, children }: { mode: LessonWorkspaceMode; children: ReactNode }) {
  return <main className="lessons-screen" data-editor={mode === "edit"}
    data-player={mode === "view"}>{children}</main>;
}
