import { useEffect, useState } from "react";
import type { ReactNode, Ref } from "react";
import type { Catalog } from "../catalog/types";
import { useCatalog } from "../catalog/use-catalog";
import { useLanguage } from "../i18n";
import type { Language } from "../i18n";
import { LessonEditor } from "./editor/editor";
import type { LessonEditorExitHandle } from "./editor/editor";
import type { Lesson } from "./shared/contract";
import { LessonImageProvider } from "./shared/image-context";
import { LessonScreen } from "./shared/screen";
import { LessonPlayer } from "./view/player";
import { lessonContentOnly } from "./shared/content-only";

type AuthoringView = { mode: "edit"; language?: Language } | { mode: "preview"; language: Language };

export function LessonWorkspace({ lesson, authoring, onBack }: {
  lesson: Lesson;
  authoring?: {
    saved?: Lesson;
    saving: boolean;
    saveFailed: boolean;
    onSave: (lesson: Lesson) => Promise<boolean>;
    onDraftChange: (lesson: Lesson) => void;
    exitRef: Ref<LessonEditorExitHandle>;
  };
  onBack: () => void;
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
    if (!authoring) return <LessonPlayer mode="view" lesson={lessonContentOnly(lesson)} catalog={catalog} onBack={onBack} />;

    if (authoringView.mode === "edit") {
      return <LessonEditor catalog={catalog} lesson={lesson} saved={authoring.saved ?? lesson} selected={selected}
        onSelect={setSelected} saving={authoring.saving} saveFailed={authoring.saveFailed} initialLocale={authoringView.language}
        onChange={authoring.onSave} onDraftChange={authoring.onDraftChange} onBack={onBack} exitRef={authoring.exitRef} onPreview={(draft, language) => {
          authoring.onDraftChange({ ...draft, createdAt: authoring.saved?.createdAt, updatedAt: authoring.saved?.updatedAt });
          setAuthoringView({ mode: "preview", language });
        }} />;
    }
    const contentLesson = lessonContentOnly(lesson);
    return <LessonPlayer mode="preview" lesson={contentLesson} catalog={catalog}
      initialStepId={contentLesson.steps.some(step => step.id === selected) ? selected : undefined}
      previewLanguage={authoringView.language} onBack={onBack}
      onEdit={() => setAuthoringView({ mode: "edit", language: authoringView.language })} />;
  }

  return <LessonScreen mode={mode}>
    <LessonImageProvider lesson={lesson}>
      <LessonWorkspaceCatalog key={mode}>{render}</LessonWorkspaceCatalog>
    </LessonImageProvider>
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
