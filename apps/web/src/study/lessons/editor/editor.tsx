import { lazy, Suspense } from "react";
import { translateMessage, useLanguage } from "../../../shared/i18n";
import type { Lesson } from "../../shared/contract";
import { StudyEditor } from "../../shared/workspace/editor";
import type { StudySectionEditor } from "../../shared/workspace/editor";
import type { StudyEditorProps } from "../../shared/workspace/project-workspace";

const RichEditor = lazy(() => import("./rich-editor"));

function LessonSectionEditor({
  active, editorLanguage, updateActive, setContentImageUploading,
}: StudySectionEditor) {
  const { t } = useLanguage();
  return <div className="lesson-step-tab-panel" key={active.id}>
    <Suspense fallback={<p role="status">{t("lessons.loadingEditor")}</p>}>
      <RichEditor key={editorLanguage} value={active.instruction} language={editorLanguage}
        label={translateMessage("lessons.instruction", editorLanguage)} onImageUploadingChange={setContentImageUploading}
        onChange={instruction => updateActive({ ...active, instruction })} />
    </Suspense>
  </div>;
}

export function LessonEditor(props: StudyEditorProps<Lesson>) {
  return <StudyEditor {...props} variant="lesson" renderSection={section => <LessonSectionEditor {...section} />} />;
}
