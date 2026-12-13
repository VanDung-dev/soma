import { useEffect, useState } from "react";
import type { ComponentType, ReactNode, Ref } from "react";
import type { Catalog } from "../catalog/types";
import { useCatalog } from "../catalog/use-catalog";
import { useLanguage } from "../i18n";
import type { Language } from "../i18n";
import type { StudyWorkspaceVariant } from "./workspace";
import type { Lesson } from "./contract";
import { LessonImageProvider } from "./image-context";
import { LessonScreen } from "./screen";

type AuthoringView = { mode: "edit"; language?: Language } | { mode: "preview"; language: Language };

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
  saving: boolean;
  saveFailed: boolean;
  initialLocale?: Language;
  onSelect: (id?: string) => void;
  onChange: (lesson: T) => Promise<boolean>;
  onDraftChange?: (lesson: T) => void;
  onPreview: (lesson: T, locale: Language) => void;
  onBack: () => void;
  exitRef?: Ref<StudyEditorExitHandle>;
};

export type StudyPlayerProps<T extends Lesson> = {
  lesson: T;
  catalog: Catalog;
  onBack: () => void;
} & (
  { mode: "preview"; onEdit: () => void; previewLanguage: Language; initialStepId?: string }
  | { mode: "view"; onEdit?: never; previewLanguage?: never; initialStepId?: never }
);

export type StudyWorkspaceProps<T extends Lesson> = {
  lesson: T;
  authoring?: {
    saved?: T;
    saving: boolean;
    saveFailed: boolean;
    onSave: (lesson: T) => Promise<boolean>;
    onDraftChange: (lesson: T) => void;
    exitRef: Ref<StudyEditorExitHandle>;
  };
  onBack: () => void;
};

export function StudyProjectWorkspace<T extends Lesson>({
  lesson, authoring, onBack, variant, Editor, Player, prepareForReading,
}: StudyWorkspaceProps<T> & {
  variant: StudyWorkspaceVariant;
  Editor: ComponentType<StudyEditorProps<T>>;
  Player: ComponentType<StudyPlayerProps<T>>;
  prepareForReading?: (lesson: T) => T;
}) {
  const [selected, setSelected] = useState<string>();
  const [authoringView, setAuthoringView] = useState<AuthoringView>({ mode: "edit" });
  const editing = !!authoring;
  const mode = authoring ? authoringView.mode : "view";

  useEffect(() => {
    if (editing) return;
    setSelected(undefined);
    setAuthoringView({ mode: "edit" });
  }, [editing]);

  function render(catalog: Catalog) {
    if (!authoring) return <Player mode="view" lesson={prepareForReading?.(lesson) ?? lesson} catalog={catalog} onBack={onBack} />;

    if (authoringView.mode === "edit") {
      return <Editor catalog={catalog} lesson={lesson} saved={authoring.saved ?? lesson} selected={selected}
        onSelect={setSelected} saving={authoring.saving} saveFailed={authoring.saveFailed} initialLocale={authoringView.language}
        onChange={authoring.onSave} onDraftChange={authoring.onDraftChange} onBack={onBack} exitRef={authoring.exitRef} onPreview={(draft, language) => {
          authoring.onDraftChange({ ...draft, createdAt: authoring.saved?.createdAt, updatedAt: authoring.saved?.updatedAt });
          setAuthoringView({ mode: "preview", language });
        }} />;
    }
    const contentLesson = prepareForReading?.(lesson) ?? lesson;
    return <Player mode="preview" lesson={contentLesson} catalog={catalog}
      initialStepId={!prepareForReading || contentLesson.steps.some(step => step.id === selected) ? selected : undefined}
      previewLanguage={authoringView.language} onBack={onBack}
      onEdit={() => setAuthoringView({ mode: "edit", language: authoringView.language })} />;
  }

  return <LessonScreen variant={variant} mode={mode}>
    <LessonImageProvider lesson={lesson} variant={variant}>
      <LessonWorkspaceCatalog key={mode} variant={variant}>{render}</LessonWorkspaceCatalog>
    </LessonImageProvider>
  </LessonScreen>;
}

function LessonWorkspaceCatalog({ children, variant }: { variant: StudyWorkspaceVariant; children: (catalog: Catalog) => ReactNode }) {
  const { t } = useLanguage();
  const { catalog, failed, retry } = useCatalog("Lesson catalog failed");

  if (catalog) return children(catalog);
  if (failed) return <>
    <p role="alert">{t("app.startup.error.title")}</p>
    <button className={`${variant}-button`} onClick={retry}>{t("lessons.retry")}</button>
  </>;
  return <p role="status">{t("app.startup.loading")}</p>;
}
