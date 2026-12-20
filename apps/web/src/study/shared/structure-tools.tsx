import { useMemo } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Catalog } from "../../shared/catalog/types";
import type { StudySession, StudyState } from "../../shared/viewer/session";
import { useLanguage } from "../../shared/preferences/i18n";

export function StudyStructureTools({ variant, catalog, session, state, ids, detailsHost, partDetails }: {
  variant: "lesson" | "quiz";
  catalog: Catalog;
  session: StudySession;
  state: Readonly<StudyState>;
  ids: string[];
  detailsHost?: HTMLElement | null;
  partDetails?: (id: string) => ReactNode;
}) {
  const { language, t } = useLanguage();
  const id = state.readingId;
  const detail = useMemo(() => ids.includes(id) ? catalog.detail(id) : undefined, [catalog, id, ids, state.structureIds]);
  const part = state.visibleIds.has(id) ? detail : undefined;
  const isolated = state.visibleIds.size === 1 && ids.length > 1;
  const otherLanguage = language === "vi" ? "en" : "vi";
  const title = part?.names[language];
  const otherName = part?.names[otherLanguage];
  const restoreRegion = () => {
    if (!session.showScene(ids)) return;
    if (part) session.browseStructure(part.source_id);
  };

  const card = part && <section className={`${variant}-part-card`}
      aria-label={t("information.panel.label")} data-structure-id={part.source_id}>
      <div className={`${variant}-part-names`}>
        <h3>{title}</h3>
        {otherName && otherName !== title && <p className="international-name" lang={otherLanguage}>{otherName}</p>}
        {part.latin && part.latin !== title && part.latin !== otherName && <p className="latin-name" lang="la">{part.latin}</p>}
      </div>
      {ids.length > 1 && !isolated && <div className={`${variant}-part-actions`}>
        <button className={`${variant}-button`} type="button"
          onClick={() => session.focus([part.source_id])}>{t("lessons.isolatePart")}</button>
      </div>}
      {isolated && <button className={`${variant}-button ${variant}-restore-region`} type="button" onClick={restoreRegion}>{t("lessons.restoreRegion")}</button>}
      {partDetails?.(part.source_id)}
    </section>;

  return <div className={`${variant}-structure-tools`}>
    <span className="sr-only" role="status">{title}</span>
    {card ? detailsHost ? createPortal(card, detailsHost) : card : null}
    {isolated && !part && <button className={`${variant}-button ${variant}-restore-region`} type="button" onClick={restoreRegion}>{t("lessons.restoreRegion")}</button>}
  </div>;
}
