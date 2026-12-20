import { useEffect, useId, useState } from "react";
import { translateMessage, useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import { SettingsOptions } from "../../shared/ui/controls";
import type { LessonQuestion, QuizDocument } from "../../shared/study/contract";
import { StudyEditor } from "../../shared/study/editor";
import type { StudySectionEditor } from "../../shared/study/editor";
import type { StudyTagAuthoring } from "../../shared/study/editor-scene";
import type { StudyEditorProps } from "../../shared/study/project-workspace";
import { LessonAnswerControl } from "../shared/answer-control";
import { exportLesson } from "../../shared/study/source";
import { LessonQuestionEditor } from "./question-editor";

function QuizTagControls({ questions, tagQuestion, tagLanguage, onSelect, onQuestionChange }: {
  questions: readonly LessonQuestion[];
  tagQuestion?: LessonQuestion;
  tagLanguage: Language;
  onSelect: (id?: string) => void;
  onQuestionChange: (question: LessonQuestion) => void;
}) {
  const tagScopeId = useId();
  return <div className="quiz-model-tag-controls">
    <SettingsOptions id={tagScopeId} label={translateMessage("quiz.tagQuestion", tagLanguage)}
      buttons={false} value={tagQuestion?.id ?? ""}
      options={[
        ["", translateMessage("quiz.tagSection", tagLanguage)],
        ...questions.map((question, index) =>
          [question.id, translateMessage("lessons.questionNumber", tagLanguage, { number: index + 1 })] as const),
      ]}
      onChange={id => onSelect(id || undefined)} />
    {!!tagQuestion?.notes?.length && <label>
      <LessonAnswerControl multiple checked={!!tagQuestion.notesAfterCheck}
        onChange={event => onQuestionChange({ ...tagQuestion,
          notesAfterCheck: event.currentTarget.checked || undefined })} />
      {translateMessage("quiz.notesAfterCheck", tagLanguage)}
    </label>}
  </div>;
}

export function QuizEditor(props: StudyEditorProps<QuizDocument>) {
  const { t } = useLanguage();
  const [tagQuestionId, setTagQuestionId] = useState<string>();
  useEffect(() => { setTagQuestionId(undefined); }, [props.selected]);

  function getTagAuthoring(
    base: StudyTagAuthoring, active: StudySectionEditor["active"], updateActive: StudySectionEditor["updateActive"],
  ): StudyTagAuthoring {
    const questions = active.singleQuestion ? active.questions ?? [] : [];
    const question = questions.find(item => item.id === tagQuestionId);

    function updateQuestion(next: LessonQuestion) {
      updateActive({ ...active, questions: questions.map(item => item.id === next.id ? next : item) });
    }

    return {
      ...base,
      instanceKey: active.id + "/" + (question?.id ?? ""),
      tags: question ? question.notes ?? [] : base.tags,
      onChange: question ? tags => updateQuestion({
        ...question, notes: tags.length ? tags : undefined, notesAfterCheck: tags.length ? question.notesAfterCheck : undefined,
      }) : base.onChange,
      controls: questions.length > 0 && <QuizTagControls questions={questions} tagQuestion={question}
        tagLanguage={base.language} onSelect={setTagQuestionId} onQuestionChange={updateQuestion} />,
    };
  }

  function renderQuizSection({ active, editorLanguage, showModel, updateActive, captureModelView }: StudySectionEditor) {
    return <>
      {active.questionRef && <p className="model-status model-error" role="status">{t("lessons.questionFileUnavailable")}</p>}
      <label className="quiz-question-layout">
        <LessonAnswerControl multiple checked={!!active.singleQuestion}
          onChange={event => updateActive({ ...active, singleQuestion: event.target.checked || undefined })} />
        {t("quiz.singleQuestion")}
      </label>
      <LessonQuestionEditor key={active.id} questions={active.questions ?? []} locale={editorLanguage}
        captureView={active.singleQuestion && showModel && !active.sceneRef ? captureModelView : undefined}
        onChange={questions => updateActive({ ...active, mode: "questions", questions, questionRef: undefined })} />
    </>;
  }

  return <StudyEditor {...props} variant="quiz" exportLesson={exportLesson} renderSection={renderQuizSection} getTagAuthoring={getTagAuthoring} />;
}
