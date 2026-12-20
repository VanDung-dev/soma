import type { Catalog } from "../../shared/catalog/types";
import { isLessonDocument } from "../../shared/study/contract";
import type { Lesson } from "../../shared/study/contract";
import { exportLesson as exportStudyLesson, importStudyDocument } from "../../shared/study/source";
import { lessonContentOnly } from "./content-only";
import type { LessonImages } from "../../shared/study/images";

export function importLesson(file: File) {
  return importStudyDocument<Lesson>(file, isLessonDocument, "Lesson");
}

export function exportLesson(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  return exportStudyLesson(lessonContentOnly(lesson), language, catalog, fileImages);
}
