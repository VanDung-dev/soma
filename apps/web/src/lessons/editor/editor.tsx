import { lazy, Suspense } from "react";
import { translateMessage, useLanguage } from "../../shared/preferences/i18n";
import type { Lesson } from "../../shared/study/contract";
import { StudyEditor } from "../../shared/study/editor";
import type { StudySectionEditor } from "../../shared/study/editor";
import type { StudyEditorProps } from "../../shared/study/project-workspace";
import { exportLesson } from "../shared/source";
import { LessonModelTagList } from "./model-tag-list";

const RichEditor = lazy(() => import("./rich-editor"));

function LessonSectionEditor({
  active, catalog, editorLanguage, tags, updateActive, updateModelTags, setContentImageUploading, settingsTrigger,
}: StudySectionEditor) {
  const { t } = useLanguage();
  return <>
    <div className="lesson-step-tab-panel" key={active.id}>
      <Suspense fallback={<p role="status">{t("lessons.loadingEditor")}</p>}>
        <RichEditor key={editorLanguage} value={active.instruction} language={editorLanguage}
          label={translateMessage("lessons.instruction", editorLanguage)} onImageUploadingChange={setContentImageUploading}
          onChange={instruction => updateActive({ ...active, instruction })} />
      </Suspense>
    </div>
    {!!tags.length && <LessonModelTagList catalog={catalog} tags={tags} language={editorLanguage}
      onChange={updateModelTags} fallbackFocus={settingsTrigger} />}
  </>;
}

export function LessonEditor(props: StudyEditorProps<Lesson>) {
  return <StudyEditor {...props} variant="lesson" exportLesson={exportLesson} renderSection={section => <LessonSectionEditor {...section} />} />;
}
