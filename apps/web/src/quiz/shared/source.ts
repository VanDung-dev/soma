import { isQuizDocument } from "../../shared/study/contract";
import type { QuizDocument } from "../../shared/study/contract";
import { importStudyDocument } from "../../shared/study/source";

export function importLesson(file: File) {
  return importStudyDocument<QuizDocument>(file, isQuizDocument, "Quiz");
}
