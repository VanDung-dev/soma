import { isQuizDocument } from "../../study/contract";
import type { QuizDocument } from "../../study/contract";
import { importStudyDocument } from "../../study/source";

export { exportLesson, newLessonId } from "../../study/source";

export function importLesson(file: File) {
  return importStudyDocument<QuizDocument>(file, isQuizDocument, "Quiz");
}
