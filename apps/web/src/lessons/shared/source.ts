import type { Catalog } from "../../catalog/types";
import { isLessonDocument } from "../../study/contract";
import type { Lesson } from "../../study/contract";
import { exportLesson as exportStudyLesson, importStudyDocument } from "../../study/source";
import { lessonContentOnly } from "./content-only";
import type { LessonImages } from "../../study/images";

export { listLessons, newLessonId, nextLessonRevision, removeLesson, saveLesson } from "../../study/source";

export function importLesson(file: File) {
  return importStudyDocument<Lesson>(file, isLessonDocument, "Lesson");
}

export function exportLesson(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  return exportStudyLesson(lessonContentOnly(lesson), language, catalog, fileImages);
}
