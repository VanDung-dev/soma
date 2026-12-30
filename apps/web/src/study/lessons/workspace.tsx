import { useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { ReactNode, Ref } from "react";
import type { Catalog } from "../../shared/catalog/types";
import { useCatalog } from "../../shared/catalog/use-catalog";
import { useLanguage } from "../../shared/i18n";
import type { Language } from "../../shared/i18n";
import type { Lesson } from "../shared/contract";
import { LessonImageProvider } from "../shared/media/image-context";
import type { LessonImages } from "../shared/storage/images";
import type { StudyEditorExitHandle } from "../shared/workspace/exit";
import { LessonScreen } from "../shared/workspace/screen";
import { StudyEditor } from "./editor/editor";
import { LessonPlayer } from "./view/player";

type StudyWorkspaceProps = {
  lesson: Lesson;
  fileImages?: LessonImages;
  progressId?: string;
  revision: number;
  authoring?: {
    saved?: Lesson;
    saving: boolean;
    saveFailed?: "save" | "conflict";
    autosave: boolean;
    cloud?: ReactNode;
    onSave: (lesson: Lesson, images: LessonImages) => Promise<boolean>;
    onDraftChange: (lesson: Lesson) => void;
    exitRef: Ref<StudyEditorExitHandle>;
  };
  onBack: () => void;
  onToggleEditing: () => void;
  exporting: boolean;
  onExport: (catalog: Catalog) => void;
};

export function StudyProjectWorkspace({
  lesson, fileImages, progressId, revision, authoring, onBack, onToggleEditing, exporting, onExport,
}: StudyWorkspaceProps) {
  const [selected, setSelected] = useState<string>();
  const [editorOutlineOpen, setEditorOutlineOpen] = useState(isTauri());
  const [locale, setLocale] = useState<Language>();
  const mode = authoring ? "edit" : "view";

  function render(catalog: Catalog) {
    if (authoring) {
      return <StudyEditor catalog={catalog} lesson={lesson} saved={authoring.saved ?? lesson} selected={selected} outlineInitiallyOpen={editorOutlineOpen}
        onSelect={setSelected} saving={authoring.saving} saveFailed={authoring.saveFailed} autosave={authoring.autosave} cloud={authoring.cloud}
        locale={locale} onLocaleChange={setLocale}
        onChange={authoring.onSave} onDraftChange={authoring.onDraftChange} onBack={onBack} exitRef={authoring.exitRef}
        onStopEditing={onToggleEditing} />;
    }
    return <LessonPlayer lesson={lesson} progressId={progressId} catalog={catalog} onBack={onBack}
      exporting={exporting} onExport={() => onExport(catalog)} onEdit={(stepId, outlineOpen) => {
      setSelected(stepId);
      setEditorOutlineOpen(outlineOpen);
      onToggleEditing();
    }} />;
  }

  return <LessonScreen mode={mode}>
    <LessonWorkspaceCatalog>{catalog =>
      <LessonImageProvider key={`${mode}-${revision}`} lesson={lesson} fileImages={fileImages}>{render(catalog)}</LessonImageProvider>
    }</LessonWorkspaceCatalog>
  </LessonScreen>;
}

function LessonWorkspaceCatalog({ children }: { children: (catalog: Catalog) => ReactNode }) {
  const { t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Lesson catalog failed");

  if (catalog) return children(catalog);
  if (failed) return <>
    <p role="alert">{t("app.startup.error.title")}</p>
    <button className="lesson-button" onClick={retry}>{t("lessons.retry")}</button>
  </>;
  return <p role="status">{t("app.startup.loading")}</p>;
}
