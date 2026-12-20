import type { Lesson } from "../shared/study/contract";
import { StudyProjectWorkspace } from "../shared/study/project-workspace";
import type { StudyWorkspaceProps } from "../shared/study/project-workspace";
import { LessonEditor } from "./editor/editor";
import { LessonPlayer } from "./view/player";
import { lessonContentOnly } from "./shared/content-only";

export function LessonWorkspace(props: StudyWorkspaceProps<Lesson>) {
  return <StudyProjectWorkspace {...props} variant="lesson" Editor={LessonEditor} Player={LessonPlayer} prepareForReading={lessonContentOnly} />;
}
