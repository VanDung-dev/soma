import type { Language, MessageKey, MessageValues } from "../../shared/preferences/i18n";
import { translateMessage } from "../../shared/preferences/i18n";
import type { LessonQuestion } from "../../shared/study/contract";
import { lessonQuestionDisplay, removeLessonChoice, selectLessonAnswer, updateLessonAnswerIds } from "../../shared/study/contract";
import { LessonAnswerControl } from "../shared/answer-control";
import { newLessonId } from "../../shared/study/source";
import { useLessonConfirm } from "../../shared/study/confirm";
import type { SceneView } from "../../shared/viewer/contracts";

function newLessonQuestion(): LessonQuestion {
  return { id: newLessonId(), prompt: { vi: "", en: "" }, explanation: { vi: "", en: "" }, answerId: "",
    choices: Array.from({ length: 2 }, () => ({ id: newLessonId(), text: { vi: "", en: "" } })) };
}

export function LessonQuestionEditor({ questions, locale, onChange, label, captureView }: {
  questions: LessonQuestion[];
  locale: Language;
  onChange: (questions: LessonQuestion[]) => void;
  label?: string;
  captureView?: () => SceneView | undefined;
}) {
  const t = (key: MessageKey, values?: MessageValues) => translateMessage(key, locale, values);
  const confirm = useLessonConfirm();
  const update = (value: LessonQuestion) => onChange(questions.map(question => question.id === value.id ? value : question));
  return <section className="quiz-question-editor quiz-fields" lang={locale} aria-label={label ?? t("lessons.questions")}>
    {questions.map((question, index) => {
      const { choices, answerIds } = lessonQuestionDisplay(question, locale, true);
      const filled = new Set(choices.map(choice => choice.id));
      const multiple = filled.size >= 3;
      const needsSingleAnswer = !multiple && answerIds.length > 1;
      return <fieldset className="quiz-question" key={question.id}>
        <legend>{t("lessons.questionNumber", { number: index + 1 })}</legend>
        <label className="quiz-question-prompt">{t("lessons.questionPrompt")}
          <textarea value={question.prompt[locale]} lang={locale} onChange={event => update({ ...question,
            prompt: { ...question.prompt, [locale]: event.target.value } })} />
        </label>
        <fieldset className="quiz-question-choices">
          <legend>{t(multiple ? "lessons.markCorrectAnswers" : "lessons.correctAnswer")}</legend>
          {needsSingleAnswer && <p className="quiz-choice-hint" role="status">{t("lessons.singleCorrectAnswerRequired")}</p>}
          {question.choices.map((choice, choiceIndex) => <div className="quiz-question-choice" key={choice.id}>
            <LessonAnswerControl multiple={multiple} name={`answer-${question.id}`} checked={!needsSingleAnswer && answerIds.includes(choice.id)}
              disabled={!filled.has(choice.id)}
              aria-label={t("lessons.markCorrect", { number: choiceIndex + 1 })} onChange={event => {
                const selected = selectLessonAnswer(answerIds, choice.id, event.target.checked, multiple);
                update(updateLessonAnswerIds(question, selected));
              }} />
            <input value={choice.text[locale]} lang={locale} aria-label={t("lessons.choiceNumber", { number: choiceIndex + 1 })}
              onChange={event => update({ ...question, choices: question.choices.map(value => value.id === choice.id
                ? { ...value, text: { ...value.text, [locale]: event.target.value } } : value) })} />
            <button className="quiz-button" onClick={() => update(removeLessonChoice(question, choice.id))}>{t("lessons.removeChoice")}</button>
          </div>)}
        </fieldset>
        <button className="quiz-button" onClick={() => update({ ...question,
          choices: [...question.choices, { id: newLessonId(), text: { vi: "", en: "" } }] })}>{t("lessons.addAnswer")}</button>
        <label className="quiz-question-explanation">{t("lessons.explanation")}
          <textarea value={question.explanation[locale]} lang={locale} onChange={event => update({ ...question,
            explanation: { ...question.explanation, [locale]: event.target.value } })} />
        </label>
        {captureView && <div className="quiz-question-view">
          <button type="button" className="quiz-button" onClick={() => {
            const view = captureView();
            if (view) update({ ...question, view });
          }}>{t(question.view ? "quiz.replaceQuestionView" : "quiz.saveQuestionView")}</button>
          {question.view && <button type="button" className="quiz-button"
            onClick={() => update({ ...question, view: undefined })}>{t("quiz.removeQuestionView")}</button>}
        </div>}
        <button className="quiz-button" onClick={async () => {
          if (await confirm(t("lessons.confirmRemoveQuestion"), t("lessons.removeQuestion"))) onChange(questions.filter(value => value.id !== question.id));
        }}>{t("lessons.removeQuestion")}</button>
      </fieldset>;
    })}
    <button className="quiz-button" onClick={() => onChange([...questions, newLessonQuestion()])}>{t("lessons.addQuestion")}</button>
  </section>;
}
