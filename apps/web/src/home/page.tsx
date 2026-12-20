import { useLanguage } from "../shared/preferences/i18n";
import { LineIcon } from "../shared/ui/icons";
import "./style.css";

const modules = [
  { id: "anatomy", title: "module.anatomy", description: "home.anatomy.description", image: "/home/anatomy.png" },
  { id: "radiology", title: "module.radiology", description: "home.radiology.description" },
  { id: "lessons", title: "module.lessons", description: "home.lessons.description", image: "/home/lessons.png" },
  { id: "quiz", title: "module.quiz", description: "home.quiz.description", image: "/home/quiz.png" },
] as const;

export function HomePage() {
  const { t } = useLanguage();

  return <main className="home-page" aria-labelledby="home-title">
    <div className="home-content">
      <header className="home-heading">
        <h1 id="home-title">Soma</h1>
        <p>{t("home.description")}</p>
      </header>
      <nav className="home-modules" aria-label={t("home.modules.label")}>
        {modules.map(module =>
          <a key={module.id} className={`home-module home-module-${module.id}`} href={`/${module.id}`} draggable={false}>
            <div className="home-module-art" aria-hidden="true">
              {module.id === "radiology" ? <LineIcon name="camera" size={24} />
                : <img src={module.image} alt="" width={640} height={640} decoding="async" draggable={false} />}
            </div>
            <div className="home-module-copy">
              <strong>{t(module.title)}</strong>
              <span>{t(module.description)}</span>
            </div>
            <span className="home-module-arrow"><LineIcon name="arrow-small-right" size={18} /></span>
          </a>,
        )}
      </nav>
      <p className="home-credit"><a href="/home/ATTRIBUTION.md" target="_blank" rel="noreferrer">{t("home.imageCredit")}</a></p>
    </div>
  </main>;
}
