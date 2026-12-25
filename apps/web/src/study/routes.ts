export type StudyRoute = { id?: undefined } | { id: string; editing: boolean };

export function studyRouteAtPath(path: string): StudyRoute | undefined {
  const normalized = path.replace(/\/+$/, "");
  if (normalized === "/study" || normalized === "/lessons") return {};
  const match = /^\/lessons\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/edit)?$/.exec(normalized);
  if (match) return { id: match[1]!, editing: !!match[2] };
}

export function studyDocumentPath(id: string, editing = false) {
  return `/lessons/${id}${editing ? "/edit" : ""}`;
}
