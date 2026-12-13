import type { Catalog } from "../../catalog/types";
import { readLesson } from "../../study/contract";
import type { Lesson } from "../../study/contract";
import { exportLesson as exportStudyLesson, importStudyDocument, listStudyDocuments } from "../../study/source";
import { lessonContentOnly } from "./content-only";

export { newLessonId, nextLessonRevision, removeLesson, saveLesson } from "../../study/source";

function isLessonDocument(value: unknown) {
  return !(value && typeof value === "object" && "kind" in value && (value.kind === "game" || value.kind === "quiz"));
}

export function listLessons() {
  return listStudyDocuments(isLessonDocument, readLesson);
}

export function importLesson(file: File) {
  return importStudyDocument<Lesson>(file, isLessonDocument, "Lesson");
}

export function exportLesson(lesson: Lesson, language: string, catalog?: Catalog) {
  return exportStudyLesson(lessonContentOnly(lesson), language, catalog);
}
