import { readLesson as readStudyLesson } from "../../study/contract";
import type { Lesson as StudyLesson } from "../../study/contract";

export * from "../../study/contract";

export type Lesson = StudyLesson & { kind: "quiz" };

export function readLesson(value: unknown, draft = false): Lesson {
  return readStudyLesson(value, draft) as Lesson;
}
