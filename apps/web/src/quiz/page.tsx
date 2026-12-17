import { newStudyDraft, StudyProjectPage } from "../study/project-page";
import type { StudyPageRoute } from "../study/project-page";
import { loadQuizLibrary } from "../study/quiz-migration";
import { quizEditPath, quizViewPath } from "./routes";
import type { Lesson } from "./shared/contract";
import { exportLesson, importLesson } from "./shared/source";
import { LessonWorkspace } from "./workspace";
import "../study/presentation.css";
import "./style.css";
import "../study/rich-content.css";
import "../study/library.css";

const paths = { library: "/quiz", edit: quizEditPath, view: quizViewPath };

function newQuizDraft(): Lesson {
  const { id, ...draft } = newStudyDraft();
  return { id, kind: "quiz", ...draft };
}

export function QuizPage(props: StudyPageRoute<Lesson>) {
  return <StudyProjectPage {...props} variant="quiz" Workspace={LessonWorkspace} paths={paths}
    createDraft={newQuizDraft} loadLibrary={loadQuizLibrary} importLesson={importLesson} exportLesson={exportLesson} />;
}
