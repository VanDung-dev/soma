import type { Lesson } from "../study/contract";
import { newStudyDraft, StudyProjectPage } from "../study/project-page";
import type { StudyPageRoute } from "../study/project-page";
import { loadQuizLibrary } from "../study/quiz-migration";
import { lessonEditPath, lessonViewPath } from "./routes";
import { exportLesson, importLesson, listLessons } from "./shared/source";
import { LessonWorkspace } from "./workspace";
import "../study/presentation.css";
import "./style.css";
import "../study/rich-content.css";
import "../study/library.css";

const paths = { library: "/lessons", edit: lessonEditPath, view: lessonViewPath };

function migrate(lessons: readonly Lesson[]) {
  void loadQuizLibrary(lessons).catch(cause => console.error("Quiz migration failed", cause));
}

export function LessonsPage(props: StudyPageRoute) {
  return <StudyProjectPage {...props} variant="lesson" Workspace={LessonWorkspace} paths={paths}
    createDraft={newStudyDraft} loadLibrary={listLessons} importLesson={importLesson} exportLesson={exportLesson} migrate={migrate} />;
}
