import type { Lesson } from "./shared/contract";
import { StudyProjectWorkspace } from "../study/project-workspace";
import type { StudyWorkspaceProps } from "../study/project-workspace";
import { LessonEditor } from "./editor/editor";
import { LessonPlayer } from "./view/player";

export function LessonWorkspace(props: StudyWorkspaceProps<Lesson>) {
  return <StudyProjectWorkspace {...props} variant="quiz" Editor={LessonEditor} Player={LessonPlayer} />;
}
