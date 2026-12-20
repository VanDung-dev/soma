import { StudyReaderWorkspace, useStudyReaderFrame, useStudyReaderProject } from "../../shared/study/reader";
import type { StudyPlayerProps } from "../../shared/study/project-workspace";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../shared/preferences/i18n";
import type { QuizDocument } from "../../shared/study/contract";
import { lessonQuestionDisplay, lessonSectionDisplay } from "../../shared/study/contract";
import { LessonQuestions, useLessonQuestionAttempt } from "./questions";
import { useLessonImages } from "../../shared/study/image-context";
import { useLessonProgress } from "./progress";
import { sectionModelTags } from "../../shared/study/model-tags";

export function QuizPlayer({ lesson, progressId = lesson.id, catalog, onBack, onEdit, exporting, onExport }: StudyPlayerProps<QuizDocument>) {
  const { t } = useLanguage();
  const project = useStudyReaderProject(lesson, catalog);
  const { locale, issues } = project;
  const { language: contentLanguage, fallback } = locale;
  const images = useLessonImages();
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const [questionBySection, setQuestionBySection] = useState(() => new Map<string, string>());
  const display = useMemo(() => lesson.steps.map(step => {
    const { questions } = lessonSectionDisplay(step, contentLanguage, fallback);
    return { id: step.id, mode: "questions" as const, questionRef: step.questionRef,
      questions: questions.map(question => lessonQuestionDisplay(question, contentLanguage, fallback)) };
  }), [contentLanguage, fallback, lesson.steps]);
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(progressId, display, issues);
  const { complete, index, showQuestions, correctQuestions, awaitingAnswers } = playback;
  const frame = useStudyReaderFrame({ variant: "quiz", lesson, hasSavedProgress, playback, updateProgress });
  const { step, showDetails, reader } = frame;
  const issue = issues.get(step.id);
  const nextDescription = awaitingAnswers ? t("lessons.answersRequired") : undefined;
  const questions = showQuestions ? display[index]?.questions ?? [] : [];
  const singleQuestion = step.singleQuestion && !complete;
  let questionIndex = 0;
  if (singleQuestion) {
    const remembered = questions.findIndex(question => question.id === questionBySection.get(step.id));
    const correct = new Set(correctQuestions);
    questionIndex = remembered >= 0 ? remembered : Math.max(0, questions.findIndex(question => !correct.has(question.id)));
  }
  const currentQuestion = singleQuestion ? questions[questionIndex] : undefined;
  const presented = currentQuestion ? [currentQuestion] : questions;
  const attempt = useLessonQuestionAttempt(currentQuestion ? `${step.id}/${currentQuestion.id}` : step.id, presented, correctQuestions);
  const modelTags = useMemo(() => {
    if (!currentQuestion?.notes?.length) return;
    const visible = new Map(sectionModelTags(step).map(tag => [tag.structureId, tag]));
    for (const tag of currentQuestion.notes) {
      if (currentQuestion.notesAfterCheck && !attempt.checked) visible.delete(tag.structureId);
      else visible.set(tag.structureId, tag);
    }
    return [...visible.values()];
  }, [step, currentQuestion, attempt.checked]);
  const questionsDisabled = !!issue;
  useEffect(() => {
    if (showDetails || !currentQuestion) return;
    reader.current?.scrollTo(0, 0);
    questionHeading.current?.focus({ preventScroll: true });
  }, [showDetails, currentQuestion, step.id]);

  function showQuestion(id: string) {
    if (questionBySection.get(step.id) !== id) {
      setQuestionBySection(current => new Map(current).set(step.id, id));
    }
  }

  function checkOrRetry() {
    if (currentQuestion) showQuestion(currentQuestion.id);
    if (attempt.checked) {
      const reset = currentQuestion
        ? updateProgress({ kind: "check_answers", stepId: step.id,
          answers: [{ questionId: currentQuestion.id, answerIds: currentQuestion.answerIds, choiceIds: [] }] })
        : updateProgress({ kind: "reset_answers", stepId: step.id });
      if (reset) attempt.reset();
      return;
    }
    const answers = presented.filter(question => question.canSubmit).map(({ id, answerIds }) => ({
      questionId: id, answerIds, choiceIds: attempt.selections.get(id) ?? [],
    }));
    if (updateProgress({ kind: "check_answers", stepId: step.id, answers }, true)) attempt.check();
  }

  return <StudyReaderWorkspace variant="quiz" lesson={lesson} onBack={onBack} onEdit={onEdit} exporting={exporting} onExport={onExport}
    catalog={catalog} project={project} frame={frame} modelView={currentQuestion?.view} modelTags={modelTags}
    progressUnsaved={progressUnsaved} nextDescription={nextDescription}
    sectionNotice={step.questionRef && <p className="model-status" role="status">{t("lessons.questionFileUnavailable")}</p>}
    footer={!complete && presented.length > 0 && <div className="quiz-question-actions">
      {currentQuestion && <nav className="quiz-question-navigation" aria-label={t("quiz.questionNavigation")}>
        <button type="button" className="quiz-button" aria-label={t("quiz.previousQuestion")} disabled={questionIndex === 0}
          onClick={() => showQuestion(questions[questionIndex - 1]!.id)}>{t("lessons.previous")}</button>
        <span aria-live="polite">{t("quiz.questionPosition", { current: questionIndex + 1, total: questions.length })}</span>
        <button type="button" className="quiz-button" aria-label={t("quiz.nextQuestion")} disabled={questionIndex + 1 >= questions.length}
          onClick={() => showQuestion(questions[questionIndex + 1]!.id)}>{t("lessons.next")}</button>
      </nav>}
      <button type="button" className="quiz-button quiz-primary"
        disabled={questionsDisabled || !presented.some(question => question.canSubmit)
          || (!!currentQuestion && !attempt.checked && !attempt.selections.get(currentQuestion.id)?.length)}
        onClick={checkOrRetry}>{t(attempt.checked ? currentQuestion ? "quiz.retryQuestion" : "lessons.redoQuestions" : "lessons.check")}</button>
    </div>}>
    <div className="quiz-reader-questions" hidden={complete || !questions.length}>
      <LessonQuestions stepId={step.id} questions={presented} locale={locale} disabled={questionsDisabled} attempt={attempt} imageUrls={images.urls}
        firstQuestionIndex={currentQuestion ? questionIndex : 0} headingRef={currentQuestion ? questionHeading : undefined} />
    </div>
  </StudyReaderWorkspace>;
}
