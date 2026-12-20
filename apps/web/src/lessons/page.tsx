import type { Lesson } from "../shared/study/contract";
import { newStudyDraft, StudyProjectPage } from "../shared/study/project-page";
import type { StudyPageRoute } from "../shared/study/project-page";
import { loadQuizLibrary } from "../shared/study/quiz-migration";
import { lessonEditPath, lessonViewPath } from "./routes";
import { listLessons } from "../shared/study/source";
import { exportLesson, importLesson } from "./shared/source";
import { LessonWorkspace } from "./workspace";
import "../shared/study/presentation.css";
import "./style.css";
import "../shared/study/rich-content.css";
import "../shared/study/library.css";

const paths = { library: "/lessons", edit: lessonEditPath, view: lessonViewPath };

function migrate(lessons: readonly Lesson[]) {
  void loadQuizLibrary(lessons).catch(cause => console.error("Quiz migration failed", cause));
}

export function LessonsPage(props: StudyPageRoute) {
  return <StudyProjectPage {...props} variant="lesson" Workspace={LessonWorkspace} paths={paths}
    createDraft={newStudyDraft} loadLibrary={listLessons} importLesson={importLesson} exportLesson={exportLesson} migrate={migrate} />;
}
