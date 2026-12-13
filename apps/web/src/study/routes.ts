export function studyRoutes(namespace: "lessons" | "quiz") {
  const id = "([a-z0-9]+(?:-[a-z0-9]+)*)";
  const edit = new RegExp(`^/${namespace}/${id}/edit/?$`);
  const view = new RegExp(`^/${namespace}/${id}/?$`);

  return {
    editId: (path: string) => edit.exec(path)?.[1],
    editPath: (documentId: string) => `/${namespace}/${documentId}/edit`,
    viewId: (path: string) => view.exec(path)?.[1],
    viewPath: (documentId: string) => `/${namespace}/${documentId}`,
  };
}
