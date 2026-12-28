import { useContext } from "react";
import { useCatalog } from "../../shared/catalog/use-catalog";
import { useLanguage } from "../../shared/i18n";
import { PlasticPackContext } from "../shared/plastic-pack";
import { PlasticAnatomy } from "./plastic";
import { ModelsWorkspace } from "./workspace";

export function AnatomyPage() {
  const pack = useContext(PlasticPackContext);
  return pack?.enabled ? <PlasticAnatomy key={pack.anatomyModel} pack={pack} /> : <AnatomyWorkspace />;
}

function AnatomyWorkspace() {
  const { t } = useLanguage();
  const { catalog, failed } = useCatalog("Catalog initialization failed", { logAfterUnmount: true });

  if (catalog) return <ModelsWorkspace catalog={catalog} />;
  if (failed) return <main className="startup" role="alert"><h1>{t("app.startup.error.title")}</h1><p>{t("app.startup.error.body")}</p><button onClick={() => window.location.reload()}>{t("app.reload")}</button></main>;
  return <main className="startup" role="status">{t("app.startup.loading")}</main>;
}
