import { useState } from "react";
import type { ComponentType, ReactNode, Ref } from "react";
import type { Catalog } from "../../../shared/catalog/types";
import { useCatalog } from "../../../shared/catalog/use-catalog";
import { useLanguage } from "../../../shared/i18n";
import type { Language } from "../../../shared/i18n";
import type { StudyDocumentKind, Lesson } from "../contract";
import { LessonImageProvider } from "../media/image-context";
import type { LessonImages } from "../storage/images";
import { LessonScreen } from "./screen";

export type StudyEditorExitHandle = {
  hasUnstagedChanges: () => boolean;
  isUploading: () => boolean;
  save: () => Promise<boolean>;
};

export type StudyEditorProps<T extends Lesson> = {
  catalog: Catalog;
  lesson: T;
  saved: T;
  selected?: string;
  outlineInitiallyOpen: boolean;
  saving: boolean;
  saveFailed: boolean;
  locale?: Language;
  onLocaleChange: (language: Language) => void;
  onSelect: (id?: string) => void;
  onChange: (lesson: T, images: LessonImages) => Promise<boolean>;
  onDraftChange: (lesson: T) => void;
  onStopEditing: () => void;
  onBack: () => void;
  exitRef?: Ref<StudyEditorExitHandle>;
};

export type StudyPlayerProps<T extends Lesson> = {
  lesson: T;
  progressId?: string;
  catalog: Catalog;
  onBack: () => void;
  onEdit: (stepId: string | undefined, outlineOpen: boolean) => void;
  exporting: boolean;
  onExport: () => void;
};

export type StudyWorkspaceProps<T extends Lesson> = {
  lesson: T;
  fileImages?: LessonImages;
  progressId?: string;
  authoring?: {
    saved?: T;
    saving: boolean;
    saveFailed: boolean;
    onSave: (lesson: T, images: LessonImages) => Promise<boolean>;
    onDraftChange: (lesson: T) => void;
    exitRef: Ref<StudyEditorExitHandle>;
  };
  onBack: () => void;
  onToggleEditing: () => void;
  exporting: boolean;
  onExport: (catalog: Catalog) => void;
};

export function StudyProjectWorkspace<T extends Lesson>({
  lesson, fileImages, progressId, authoring, onBack, onToggleEditing, exporting, onExport, variant, Editor, Player, prepareForReading,
}: StudyWorkspaceProps<T> & {
  variant: StudyDocumentKind;
  Editor: ComponentType<StudyEditorProps<T>>;
  Player: ComponentType<StudyPlayerProps<T>>;
  prepareForReading?: (lesson: T) => T;
}) {
  const [selected, setSelected] = useState<string>();
  const [editorOutlineOpen, setEditorOutlineOpen] = useState(false);
  const [locale, setLocale] = useState<Language>();
  const mode = authoring ? "edit" : "view";

  function render(catalog: Catalog) {
    if (authoring) {
      return <Editor catalog={catalog} lesson={lesson} saved={authoring.saved ?? lesson} selected={selected} outlineInitiallyOpen={editorOutlineOpen}
        onSelect={setSelected} saving={authoring.saving} saveFailed={authoring.saveFailed}
        locale={locale} onLocaleChange={setLocale}
        onChange={authoring.onSave} onDraftChange={authoring.onDraftChange} onBack={onBack} exitRef={authoring.exitRef}
        onStopEditing={onToggleEditing} />;
    }
    return <Player lesson={prepareForReading?.(lesson) ?? lesson} progressId={progressId} catalog={catalog} onBack={onBack}
      exporting={exporting} onExport={() => onExport(catalog)} onEdit={(stepId, outlineOpen) => {
      setSelected(stepId);
      setEditorOutlineOpen(outlineOpen);
      onToggleEditing();
    }} />;
  }

  return <LessonScreen variant={variant} mode={mode}>
    <LessonImageProvider key={mode} lesson={lesson} variant={variant} fileImages={fileImages}>
      <LessonWorkspaceCatalog variant={variant}>{render}</LessonWorkspaceCatalog>
    </LessonImageProvider>
  </LessonScreen>;
}

function LessonWorkspaceCatalog({ children, variant }: { variant: StudyDocumentKind; children: (catalog: Catalog) => ReactNode }) {
  const { t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Lesson catalog failed");

  if (catalog) return children(catalog);
  if (failed) return <>
    <p role="alert">{t("app.startup.error.title")}</p>
    <button className={`${variant}-button`} onClick={retry}>{t("lessons.retry")}</button>
  </>;
  return <p role="status">{t("app.startup.loading")}</p>;
}
