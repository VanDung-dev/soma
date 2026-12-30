import { useId, useState } from "react";
import type { Ref } from "react";
import { useLanguage } from "../../../shared/i18n";
import type { LessonQuestionDisplay, LessonLocale } from "../../shared/contract";
import { lessonText, selectLessonAnswer } from "../../shared/contract";
import { LineIcon } from "../../../shared/ui/icons";
import { LessonAnswerControl } from "../shared/answer-control";
import { lessonHtml } from "../../shared/rich-text";
const noImages = new Map<string, string>();

type Selections = ReadonlyMap<string, readonly string[]>;
type Attempt = { selections: Selections; checked: boolean };

export function useLessonQuestionAttempt(stepId: string, questions: readonly LessonQuestionDisplay[], correctQuestions: readonly string[]) {
  const [attempts, setAttempts] = useState(() => new Map<string, Attempt>());
  const passedIds = new Set(correctQuestions);
  const savedSelections = new Map(questions.filter(question => passedIds.has(question.id)).map(question => [question.id, question.answerIds]));
  const attempt = attempts.get(stepId);
  const selections = attempt?.selections ?? savedSelections;
  const checked = attempt?.checked ?? (questions.length > 0 && savedSelections.size === questions.length);

  const answerable = questions.filter(question => question.canSubmit);
  const correct = answerable.filter(({ id, answerIds }) => {
    const selected = selections.get(id) ?? [];
    return selected.length === answerIds.length && selected.every(choice => answerIds.includes(choice));
  });
  const correctIds = new Set(correct.map(question => question.id));

  function select(questionId: string, choiceId: string, chosen: boolean, multiple: boolean) {
    setAttempts(current => {
      const previous = current.get(stepId)?.selections ?? savedSelections;
      const selected = selectLessonAnswer(previous.get(questionId) ?? [], choiceId, chosen, multiple);
      return new Map(current).set(stepId, { selections: new Map(previous).set(questionId, selected), checked: false });
    });
  }

  return { selections, checked, correctIds, select,
    canCheck: answerable.length > 0 && answerable.every(question => selections.get(question.id)?.length),
    check: () => setAttempts(current => new Map(current).set(stepId, { selections, checked: true })),
    reset: () => setAttempts(current => new Map(current).set(stepId, { checked: false,
      selections: new Map(correct.length === answerable.length ? [] : correct.map(question => [question.id, question.answerIds])) })),
  };
}

export function LessonQuestions({ stepId, questions, locale: { language, fallback }, disabled, attempt, imageUrls = noImages,
  firstQuestionIndex = 0, headingRef }: {
  stepId: string;
  questions: readonly LessonQuestionDisplay[];
  locale: LessonLocale;
  disabled: boolean;
  attempt: ReturnType<typeof useLessonQuestionAttempt>;
  imageUrls?: Map<string, string>;
  firstQuestionIndex?: number;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const { t } = useLanguage();
  const headingPrefix = useId();
  const { selections, checked, correctIds, select } = attempt;

  return <div className="quiz-questions">
    {questions.map((question, index) => {
      const key = `${stepId}/${question.id}`;
      const { answerIds, choices, canSubmit } = question;
      const multiple = choices.length >= 3 && answerIds.length > 1;
      const selected = selections.get(question.id) ?? [];
      const revealed = checked && canSubmit;
      const correct = revealed && correctIds.has(question.id);
      const headingId = `${headingPrefix}-${question.id}`;
      const prompt = lessonText(question.prompt, language, fallback);
      const explanation = revealed ? lessonHtml(question.explanation, language, imageUrls, fallback).trim() : "";
      return <section className="quiz-question" key={key} aria-labelledby={headingId}>
        <h3 id={headingId} ref={index === 0 ? headingRef : undefined} tabIndex={headingRef ? -1 : undefined}>
          {t("lessons.questionNumber", { number: firstQuestionIndex + index + 1 })}
        </h3>
        <fieldset className="quiz-choices" disabled={disabled || checked || !canSubmit} aria-labelledby={prompt ? undefined : headingId}
          aria-describedby={multiple ? `${headingId}-hint` : undefined}>
          {prompt && <legend>{prompt}</legend>}
          {multiple && <p className="quiz-choice-hint" id={`${headingId}-hint`}>{t("lessons.selectCorrectAnswers")}</p>}
          <div className="quiz-choice-grid">
            {choices.map(choice => {
              const chosen = selected.includes(choice.id);
              const result = revealed ? answerIds.includes(choice.id) ? "correct" : chosen ? "incorrect" : undefined : undefined;
              return <label key={choice.id} data-answer-result={result}>
                <LessonAnswerControl multiple={multiple} name={key} checked={chosen}
                  aria-describedby={result ? `${headingId}-${result}` : undefined}
                  onChange={event => select(question.id, choice.id, event.target.checked, multiple)} />
                <span>{choice.label}</span>
                {result && <LineIcon name={result === "correct" ? "check-circle" : "close-small"} size={20} />}
              </label>;
            })}
          </div>
        </fieldset>
        {revealed && <>
          <span className="sr-only" id={`${headingId}-correct`}>{t("lessons.correctOption")}</span>
          <span className="sr-only" id={`${headingId}-incorrect`}>{t("lessons.incorrectOption")}</span>
        </>}
        <p className="sr-only" role="status">
          {revealed ? t(correct ? "lessons.correct" : selected.length ? "lessons.incorrect" : "lessons.unanswered") : null}
        </p>
        {explanation && <section className="quiz-answer-explanation" aria-labelledby={`${headingId}-explanation`}>
          <h4 id={`${headingId}-explanation`}>{t("lessons.explanation")}</h4>
          <div className="lesson-rich-content" dangerouslySetInnerHTML={{ __html: explanation }} />
        </section>}
      </section>;
    })}
  </div>;
}
