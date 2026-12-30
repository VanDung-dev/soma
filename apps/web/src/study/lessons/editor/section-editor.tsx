import { lazy, Suspense, useId, useState } from "react";
import { translateMessage, useLanguage } from "../../../shared/i18n";
import type { Language } from "../../../shared/i18n";
import { SettingsOptions } from "../../../shared/ui/controls";
import { lessonMode } from "../../shared/contract";
import type { LessonMode, LessonQuestion, LessonStep } from "../../shared/contract";
import type { StudyTagAuthoring } from "../../shared/viewer/editor-scene";
import type { SceneView } from "../../../shared/viewer/contracts";
import { LessonAnswerControl } from "../shared/answer-control";
import { LessonQuestionEditor } from "./question-editor";

const RichEditor = lazy(() => import("./rich-editor"));

function QuestionTagControls({ questions, tagQuestion, tagLanguage, onSelect, onQuestionChange }: {
  questions: readonly LessonQuestion[];
  tagQuestion?: LessonQuestion;
  tagLanguage: Language;
  onSelect: (id?: string) => void;
  onQuestionChange: (question: LessonQuestion) => void;
}) {
  const tagScopeId = useId();
  return <div className="quiz-model-tag-controls">
    <SettingsOptions id={tagScopeId} label={translateMessage("lessons.tagQuestion", tagLanguage)}
      buttons={false} value={tagQuestion?.id ?? ""}
      options={[
        ["", translateMessage("lessons.tagSection", tagLanguage)],
        ...questions.map((question, index) =>
          [question.id, translateMessage("lessons.questionNumber", tagLanguage, { number: index + 1 })] as const),
      ]}
      onChange={id => onSelect(id || undefined)} />
    {!!tagQuestion?.notes?.length && <label>
      <LessonAnswerControl multiple checked={!!tagQuestion.notesAfterCheck}
        onChange={event => onQuestionChange({ ...tagQuestion,
          notesAfterCheck: event.currentTarget.checked || undefined })} />
      {translateMessage("lessons.notesAfterCheck", tagLanguage)}
    </label>}
  </div>;
}

export function useQuestionTagAuthoring(base: StudyTagAuthoring, active: LessonStep | undefined, updateActive: (step: LessonStep) => void): StudyTagAuthoring {
  const [selection, setSelection] = useState<{ stepId: string; questionId?: string }>();
  if (!active || (active.mode ?? lessonMode(active)) === "content" || !active.singleQuestion || !active.questions?.length) return base;
  const questions = active.questions;
  const question = selection?.stepId === active.id ? questions.find(item => item.id === selection.questionId) : undefined;
  const updateQuestion = (next: LessonQuestion) =>
    updateActive({ ...active, questions: questions.map(item => item.id === next.id ? next : item) });
  return {
    ...base,
    instanceKey: active.id + "/" + (question?.id ?? ""),
    tags: question ? question.notes ?? [] : base.tags,
    onChange: question ? tags => updateQuestion({
      ...question, notes: tags.length ? tags : undefined, notesAfterCheck: tags.length ? question.notesAfterCheck : undefined,
    }) : base.onChange,
    controls: <QuestionTagControls questions={questions} tagQuestion={question} tagLanguage={base.language}
      onSelect={questionId => setSelection({ stepId: active.id, questionId })} onQuestionChange={updateQuestion} />,
  };
}

export function LessonSectionEditor({ active, editorLanguage, showModel, updateActive, captureModelView, contentImageUploading, setContentImageUploading }: {
  active: LessonStep;
  editorLanguage: Language;
  showModel: boolean;
  updateActive: (step: LessonStep) => void;
  captureModelView: () => SceneView | undefined;
  contentImageUploading: boolean;
  setContentImageUploading: (uploading: boolean) => void;
}) {
  const { t } = useLanguage();
  const modeId = useId();
  const mode = active.mode ?? lessonMode(active);
  const text = (key: "lessons.sectionType" | "lessons.mode.content" | "lessons.mode.questions") =>
    translateMessage(key, editorLanguage);
  return <div className="lesson-step-tab-panel">
    <SettingsOptions<LessonMode> id={modeId} label={text("lessons.sectionType")} value={mode} buttons disabled={contentImageUploading}
      options={[["content", text("lessons.mode.content")], ["questions", text("lessons.mode.questions")]]}
      onChange={mode => updateActive({ ...active, mode })} />
    {mode !== "questions" && <Suspense fallback={<p role="status">{t("lessons.loadingEditor")}</p>}>
      <RichEditor key={editorLanguage} value={active.instruction} language={editorLanguage}
        label={translateMessage("lessons.instruction", editorLanguage)} onImageUploadingChange={setContentImageUploading}
        onChange={instruction => updateActive({ ...active, instruction })} />
    </Suspense>}
    {mode !== "content" && <>
      {active.questionRef && <p className="model-status model-error" role="status">{t("lessons.questionFileUnavailable")}</p>}
      <label className="quiz-question-layout">
        <LessonAnswerControl multiple checked={!!active.singleQuestion}
          onChange={event => updateActive({ ...active, singleQuestion: event.target.checked || undefined })} />
        {t("lessons.singleQuestion")}
      </label>
      <LessonQuestionEditor questions={active.questions ?? []} locale={editorLanguage}
        captureView={active.singleQuestion && showModel && !active.sceneRef ? captureModelView : undefined}
        onChange={questions => updateActive({ ...active, questions, questionRef: undefined })} />
    </>}
  </div>;
}
