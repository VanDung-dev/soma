import type { QuizDocument } from "../shared/study/contract";
import { StudyProjectWorkspace } from "../shared/study/project-workspace";
import type { StudyWorkspaceProps } from "../shared/study/project-workspace";
import { QuizEditor } from "./editor/editor";
import { QuizPlayer } from "./view/player";

export function QuizWorkspace(props: StudyWorkspaceProps<QuizDocument>) {
  return <StudyProjectWorkspace {...props} variant="quiz" Editor={QuizEditor} Player={QuizPlayer} />;
}
