import { newStudyDraft, StudyProjectPage } from "../shared/study/project-page";
import type { StudyPageRoute } from "../shared/study/project-page";
import { loadQuizLibrary } from "../shared/study/quiz-migration";
import { quizEditPath, quizViewPath } from "./routes";
import type { QuizDocument } from "../shared/study/contract";
import { exportLesson } from "../shared/study/source";
import { importLesson } from "./shared/source";
import { QuizWorkspace } from "./workspace";
import "../shared/study/presentation.css";
import "./style.css";
import "../shared/study/rich-content.css";
import "../shared/study/library.css";

const paths = { library: "/quiz", edit: quizEditPath, view: quizViewPath };

function newQuizDraft(): QuizDocument {
  const { id, ...draft } = newStudyDraft();
  return { id, kind: "quiz", ...draft };
}

export function QuizPage(props: StudyPageRoute<QuizDocument>) {
  return <StudyProjectPage {...props} variant="quiz" Workspace={QuizWorkspace} paths={paths}
    createDraft={newQuizDraft} loadLibrary={loadQuizLibrary} importLesson={importLesson} exportLesson={exportLesson} />;
}
