import type { HTMLAttributes, ReactNode } from "react";
import { useLanguage } from "../../shared/i18n";
import { WorkspaceLayout } from "../../shared/ui/workspace-layout";
import "./style.css";

export function ModelWorkspace({ children, ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  const { t } = useLanguage();
  return <WorkspaceLayout {...props}>
    <a className="skip-link" href="#workspace">{t("app.skipToWorkspace")}</a>
    {children}
  </WorkspaceLayout>;
}
