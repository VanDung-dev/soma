import type { Catalog } from "../shared/catalog/types";
import { useLanguage } from "../shared/preferences/i18n";
import { ModelViewer } from "./model-viewer";
import { WorkspaceLayout } from "../shared/ui/workspace-layout";

export function StudyApp({ catalog }: { catalog: Catalog }) {
  const { t } = useLanguage();
  return <WorkspaceLayout className="study-shell">
    <a className="skip-link" href="#workspace">{t("app.skipToWorkspace")}</a>
    <ModelViewer catalog={catalog} />
  </WorkspaceLayout>;
}
