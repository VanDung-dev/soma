import { useId, useState } from "react";
import { useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import type { LessonQuestionDisplay } from "../shared/contract";
import { lessonText, selectLessonAnswer } from "../shared/contract";
import { LessonAnswerControl } from "../shared/answer-control";
import { lessonHtml } from "../shared/rich-text";
import { useLessonImages } from "../shared/image-context";

type Selections = ReadonlyMap<string, readonly string[]>;
type Attempt = { selections: Selections; checked: boolean };

export function useLessonQuestionAttempt(stepId: string, questions: readonly LessonQuestionDisplay[], correctQuestions: readonly string[]) {
  const [attempts, setAttempts] = useState(() => new Map<string, Attempt>());
  const correctIds = new Set(correctQuestions);
  const savedSelections = new Map(questions.filter(question => correctIds.has(question.id)).map(question => [question.id, question.answerIds]));
  const attempt = attempts.get(stepId);
  const selections = attempt?.selections ?? savedSelections;
  const checked = attempt?.checked ?? (questions.length > 0 && savedSelections.size === questions.length);

  function select(questionId: string, choiceId: string, chosen: boolean, multiple: boolean) {
    setAttempts(current => {
      const previous = current.get(stepId)?.selections ?? savedSelections;
      const selected = selectLessonAnswer(previous.get(questionId) ?? [], choiceId, chosen, multiple);
      return new Map(current).set(stepId, { selections: new Map(previous).set(questionId, selected), checked: false });
    });
  }

  return { selections, checked, correctIds, select,
    check: () => setAttempts(current => new Map(current).set(stepId, { selections, checked: true })),
    reset: () => setAttempts(current => new Map(current).set(stepId, { selections: new Map(), checked: false })),
  };
}

export function LessonQuestions({ stepId, questions, previewLocale, disabled, attempt }: {
  stepId: string;
  questions: readonly LessonQuestionDisplay[];
  previewLocale?: Language;
  disabled: boolean;
  attempt: ReturnType<typeof useLessonQuestionAttempt>;
}) {
  const { language, t } = useLanguage();
  const contentLanguage = previewLocale ?? language;
  const images = useLessonImages();
  const headingPrefix = useId();
  const { selections, checked, correctIds, select } = attempt;

  return <div className="lesson-questions">
    {questions.map((question, index) => {
      const key = `${stepId}/${question.id}`;
      const { answerIds, choices, canSubmit } = question;
      const multiple = choices.length >= 3 && answerIds.length > 1;
      const selected = selections.get(question.id) ?? [];
      const revealed = checked && canSubmit;
      const correct = revealed && correctIds.has(question.id);
      const headingId = `${headingPrefix}-${question.id}`;
      const prompt = lessonText(question.prompt, contentLanguage, previewLocale === undefined);
      const explanation = revealed ? lessonHtml(question.explanation, contentLanguage, images.urls, previewLocale === undefined).trim() : "";
      return <section className="lesson-question" key={key} aria-labelledby={headingId}>
        <h3 id={headingId}>{t("lessons.questionNumber", { number: index + 1 })}</h3>
        <fieldset className="lesson-choices" disabled={disabled || checked || !canSubmit} aria-labelledby={prompt ? undefined : headingId}
          aria-describedby={multiple ? `${headingId}-hint` : undefined}>
          {prompt && <legend>{prompt}</legend>}
          {multiple && <p className="lesson-choice-hint" id={`${headingId}-hint`}>{t("lessons.selectCorrectAnswers")}</p>}
          <div className="lesson-choice-grid">
            {choices.map(choice => {
              const chosen = selected.includes(choice.id);
              const result = revealed ? answerIds.includes(choice.id) ? "correct" : chosen ? "incorrect" : undefined : undefined;
              return <label key={choice.id} data-answer-result={result}>
                <LessonAnswerControl multiple={multiple} name={key} checked={chosen}
                  aria-describedby={result ? `${headingId}-${result}` : undefined}
                  onChange={event => select(question.id, choice.id, event.target.checked, multiple)} />
                <span>{choice.label}</span>
              </label>;
            })}
          </div>
        </fieldset>
        {revealed && <>
          <span className="sr-only" id={`${headingId}-correct`}>{t("lessons.correctOption")}</span>
          <span className="sr-only" id={`${headingId}-incorrect`}>{t("lessons.incorrectOption")}</span>
        </>}
        <p className={revealed && !correct ? "lesson-feedback" : "sr-only"} role="status">
          {revealed ? t(correct ? "lessons.correct" : selected.length ? "lessons.incorrect" : "lessons.unanswered") : null}
        </p>
        {explanation && <section className="lesson-answer-explanation" aria-labelledby={`${headingId}-explanation`}>
          <h4 id={`${headingId}-explanation`}>{t("lessons.explanation")}</h4>
          <div className="lesson-rich-content" dangerouslySetInnerHTML={{ __html: explanation }} />
        </section>}
      </section>;
    })}
  </div>;
}
