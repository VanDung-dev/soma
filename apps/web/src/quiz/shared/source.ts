import { importStudyDocument, listStudyDocuments } from "../../study/source";
import { readLesson } from "./contract";
import type { Lesson } from "./contract";

export { exportLesson, newLessonId, nextLessonRevision, removeLesson, saveLesson } from "../../study/source";

function isQuizDocument(value: unknown) {
  return !!value && typeof value === "object" && "kind" in value && value.kind === "quiz";
}

export function listLessons() {
  return listStudyDocuments(isQuizDocument, readLesson);
}

export function importLesson(file: File) {
  return importStudyDocument<Lesson>(file, isQuizDocument, "Quiz");
}
