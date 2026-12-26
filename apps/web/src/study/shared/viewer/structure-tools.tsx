import { useMemo } from "react";
import type { ReactNode } from "react";
import type { Catalog } from "../../../shared/catalog/types";
import type { StudySession, StudyState } from "../../../shared/viewer/session";
import { useLanguage } from "../../../shared/i18n";

export function StudyStructureTools({ catalog, session, state, ids, partDetails }: {

  catalog: Catalog;
  session: StudySession;
  state: Readonly<StudyState>;
  ids: string[];
  partDetails?: (id: string) => ReactNode;
}) {
  const { language, otherLanguage, t } = useLanguage();
  const id = state.readingId;
  const detail = useMemo(() => ids.includes(id) ? catalog.detail(id) : undefined, [catalog, id, ids, state.structureIds]);
  const part = state.visibleIds.has(id) ? detail : undefined;
  const isolated = state.visibleIds.size === 1 && ids.length > 1;
  const title = part?.names[language];
  const otherName = part?.names[otherLanguage];
  const restoreRegion = () => {
    if (!session.showScene(ids)) return;
    if (part) session.browseStructure(part.source_id);
  };

  const restoreButton = isolated && <button className="lesson-button lesson-restore-region" type="button" onClick={restoreRegion}>
    {t("lessons.restoreRegion")}
  </button>;

  return <div className="lesson-structure-tools">
    <span className="sr-only" role="status">{title}</span>
    {part ? <section className="lesson-part-card"
      aria-label={t("information.panel.label")} data-structure-id={part.source_id}>
      <div className="lesson-part-names">
        <h3>{title}</h3>
        {otherName && otherName !== title && <p className="international-name" lang={otherLanguage}>{otherName}</p>}
        {part.latin && part.latin !== title && part.latin !== otherName && <p className="latin-name" lang="la">{part.latin}</p>}
      </div>
      {ids.length > 1 && !isolated && <div className="lesson-part-actions">
        <button className="lesson-button" type="button"
          onClick={() => session.focus([part.source_id])}>{t("lessons.isolatePart")}</button>
      </div>}
      {restoreButton}
      {partDetails?.(part.source_id)}
    </section> : restoreButton}
  </div>;
}
