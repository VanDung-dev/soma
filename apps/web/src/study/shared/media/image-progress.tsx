import type { StudyDocumentKind } from "../contract";
import { useLanguage } from "../../../shared/i18n";
import type { LessonImageStage } from "../storage/archive";

export function LessonImageProgress({ variant = "lesson", stage }: { variant?: StudyDocumentKind; stage: LessonImageStage }) {
  const { t } = useLanguage();
  const label = t(`lessons.image.${stage}`);
  return <div className={`${variant}-image-progress`} role="status"><progress aria-label={label} /><span>{label}</span></div>;
}
