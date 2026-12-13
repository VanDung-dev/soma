import { useEffect, useState } from "react";
import type { RefObject } from "react";
import type { Catalog } from "../../catalog/types";
import { useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import { loadModelMetadata } from "../../model-assets";
import type { ModelTag } from "../../study/contract";
import { modelTagName } from "../../study/model-tags";

export function LessonModelTagList({ catalog, tags, language, onChange, fallbackFocus }: {
  catalog: Catalog;
  tags: readonly ModelTag[];
  language: Language;
  onChange: (tags: ModelTag[]) => void;
  fallbackFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [metadata, setMetadata] = useState<{ catalog: Catalog; failed: boolean }>();
  const rows = tags.map(({ structureId }) => modelTagName(catalog, structureId, language));
  const metadataChecked = metadata?.catalog === catalog;
  const loading = open && !metadataChecked && rows.some(title => !title);

  useEffect(() => {
    if (!loading) return;
    const abort = new AbortController();
    void loadModelMetadata(catalog, abort.signal).then(() => {
      if (!abort.signal.aborted) setMetadata({ catalog, failed: false });
    }).catch(error => {
      if (abort.signal.aborted) return;
      abort.abort();
      console.error("Lesson tag names failed to load", error);
      setMetadata({ catalog, failed: true });
    });
    return () => abort.abort();
  }, [catalog, loading]);

  return <details className="lesson-label-editor" onToggle={event => {
    const expanded = event.currentTarget.open;
    if (!expanded && metadata?.failed) setMetadata(undefined);
    setOpen(expanded);
  }}>
    <summary>{t("study.modelTags")}</summary>
    {loading && <p className="lesson-label-status" role="status">{t("lessons.loadingStructures")}</p>}
    <ul>{tags.map(({ structureId }, index) => {
      const title = rows[index];
      if (!title && !metadataChecked) return null;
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
