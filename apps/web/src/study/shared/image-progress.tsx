import type { StudyWorkspaceVariant } from "./workspace";
import { useLanguage } from "../../shared/preferences/i18n";
import type { LessonImageStage } from "./archive";

export function LessonImageProgress({ variant = "lesson", stage }: { variant?: StudyWorkspaceVariant; stage: LessonImageStage }) {
  const { t } = useLanguage();
  const label = t(`lessons.image.${stage}`);
  return <div className={`${variant}-image-progress`} role="status"><progress aria-label={label} /><span>{label}</span></div>;
}
