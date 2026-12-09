export function quizEditId(path: string) {
  return /^\/quiz\/([a-z0-9]+(?:-[a-z0-9]+)*)\/edit\/?$/.exec(path)?.[1];
}

export function quizEditPath(id: string) {
  return `/quiz/${id}/edit`;
}

export function quizViewId(path: string) {
  return /^\/quiz\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path)?.[1];
}

export function quizViewPath(id: string) {
  return `/quiz/${id}`;
}
