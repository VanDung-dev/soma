import { useState } from "react";
import type { RefObject } from "react";
import type { Catalog } from "../../shared/catalog/types";
import { useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import type { ModelTag } from "../../shared/study/contract";
import { useStudyModelMetadata } from "../../shared/study/model-metadata";
import { modelTagName } from "../../shared/study/model-tags";

export function LessonModelTagList({ catalog, tags, language, onChange, fallbackFocus }: {
  catalog: Catalog;
  tags: readonly ModelTag[];
  language: Language;
  onChange: (tags: ModelTag[]) => void;
  fallbackFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const rows = tags.map(({ structureId }) => modelTagName(catalog, structureId, language));
  const needsMetadata = open && rows.some(title => !title);
  const { status, resetFailure } = useStudyModelMetadata(catalog, needsMetadata, "Lesson tag names failed to load");
  const loading = needsMetadata && !status;

  return <details className="lesson-label-editor" onToggle={event => {
    const expanded = event.currentTarget.open;
    if (!expanded && status === "failed") resetFailure();
    setOpen(expanded);
  }}>
    <summary>{t("study.modelTags")}</summary>
    {loading && <p className="lesson-label-status" role="status">{t("lessons.loadingStructures")}</p>}
    <ul>{tags.map(({ structureId }, index) => {
      const title = rows[index];
      if (!title && !status) return null;
      const name = title?.name ?? t("study.unavailableTagStructure", { number: index + 1 });
      return <li key={structureId}>
        <span lang={title?.nameLanguage}>{name}</span>
        <button type="button" className="lesson-button" aria-label={t("study.removeNamedModelTag", { name })}
          onClick={event => {
            const row = event.currentTarget.parentElement;
            const next = row?.nextElementSibling?.querySelector("button")
              ?? row?.previousElementSibling?.querySelector("button") ?? fallbackFocus.current;
            next?.focus({ preventScroll: true });
            onChange(tags.filter(tag => tag.structureId !== structureId));
          }}>{t("study.removeModelTag")}</button>
      </li>;
    })}</ul>
  </details>;
}
