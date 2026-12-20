import type { StudyWorkspaceVariant } from "./shared/workspace";

export type StudyFilter = "all" | StudyWorkspaceVariant;
export type StudyRoute = { id?: undefined; filter: StudyFilter } |
  { id: string; variant: StudyWorkspaceVariant; editing: boolean };

export function studyRouteAtPath(path: string): StudyRoute | undefined {
  switch (path.replace(/\/+$/, "")) {
    case "/study": return { filter: "all" };
    case "/lessons": return { filter: "lesson" };
    case "/quiz": return { filter: "quiz" };
  }
  const match = /^\/(lessons|quiz)\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/edit)?\/?$/.exec(path);
  if (!match) return;
  const variant = match[1] === "quiz" ? "quiz" : "lesson";
  return { id: match[2]!, variant, editing: !!match[3] };
}

export function studyDocumentPath(variant: StudyWorkspaceVariant, id: string, editing = false) {
  return `/${variant === "quiz" ? "quiz" : "lessons"}/${id}${editing ? "/edit" : ""}`;
}
