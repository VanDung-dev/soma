import type { Catalog } from "../../../shared/catalog/types";
import type { Lesson } from "../../shared/contract";
import { exportLesson as exportStudyLesson } from "../../shared/source";
import { lessonContentOnly } from "./content-only";
import type { LessonImages } from "../../shared/images";

export function exportLesson(lesson: Lesson, language: string, catalog?: Catalog, fileImages?: LessonImages) {
  return exportStudyLesson(lessonContentOnly(lesson), language, catalog, fileImages);
}
