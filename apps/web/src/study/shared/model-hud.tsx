import type { ReactNode } from "react";
import type { StudyState } from "../../shared/viewer/session";
import { ViewerLoadingProgress, ViewerStatusNotice } from "../../shared/viewer/viewer-status";
import { useLanguage } from "../../shared/preferences/i18n";

export function LessonModelHud({
  className, state, totalSystems = 0, status, beforeStatus, afterStatus, actions, showProgress = true, showCredit = true, variant = "lesson",
}: {
  className: string;
  variant?: "lesson" | "quiz";
  state?: Readonly<StudyState>;
  totalSystems?: number;
  status?: ReactNode;
  beforeStatus?: ReactNode;
  afterStatus?: ReactNode;
  actions?: ReactNode;
  showProgress?: boolean;
  showCredit?: boolean;
}) {
  const { t } = useLanguage();
  return <>
    <div className={`model-hud ${variant}-model-hud ${className}`}>
      {beforeStatus}
      {status ?? (state && <ViewerStatusNotice state={state} totalSystems={totalSystems} />)}
      {showProgress && state?.building && !state.error && <ViewerLoadingProgress loadedSystems={state.loadedSystems} totalSystems={totalSystems} />}
      {afterStatus}
      {actions && <div className={`study-model-tools ${variant}-model-tools`}>{actions}</div>}
    </div>
    {showCredit && <a className={`study-model-credit ${variant}-model-credit`} href="/models/z-anatomy/ATTRIBUTION.md" target="_blank" rel="noreferrer"
      aria-label={t("credit.link")}>Z-Anatomy</a>}
  </>;
}
