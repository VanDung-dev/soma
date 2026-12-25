import { StudyReaderWorkspace, useStudyReaderFrame, useStudyReaderProject } from "../../shared/workspace/reader";
import type { Catalog } from "../../../shared/catalog/types";
import type { Lesson } from "../../shared/contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../../shared/i18n";
import { lessonMode, lessonQuestionDisplay, lessonSectionDisplay } from "../../shared/contract";
import { LessonQuestions, useLessonQuestionAttempt } from "./questions";
import { lessonHtml } from "../../shared/rich-text";
import { useLessonImages } from "../../shared/media/image-context";
import { useLessonProgress } from "../../shared/workspace/progress";
import { sectionModelTags } from "../../shared/viewer/model-tags";

type StudyPlayerProps = {
  lesson: Lesson;
  progressId?: string;
  catalog: Catalog;
  onBack: () => void;
  onEdit: (stepId: string | undefined, outlineOpen: boolean) => void;
  exporting: boolean;
  onExport: () => void;
};

export function LessonPlayer({ lesson, progressId = lesson.id, catalog, onBack, onEdit, exporting, onExport }: StudyPlayerProps) {
  const { t } = useLanguage();
  const project = useStudyReaderProject(lesson, catalog);
  const { locale, issues } = project;
  const { language: contentLanguage, fallback } = locale;
  const images = useLessonImages();
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const [questionBySection, setQuestionBySection] = useState(() => new Map<string, string>());
  const display = useMemo(() => lesson.steps.map(step => {
    const mode = step.mode ?? lessonMode(step);
    const { questions, instructionLanguage } = lessonSectionDisplay({ ...step, mode }, contentLanguage, fallback);
    return { id: step.id, mode, instructionLanguage, questionRef: mode === "content" ? undefined : step.questionRef,
      questions: questions.map(question => lessonQuestionDisplay(question, contentLanguage, fallback)) };
  }), [contentLanguage, fallback, lesson.steps]);
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(progressId, display, issues);
  const { complete, index, showQuestions, correctQuestions, awaitingAnswers } = playback;
  const frame = useStudyReaderFrame({ lesson, hasSavedProgress, playback, updateProgress });
  const { step, showDetails, reader } = frame;
  const sectionDisplay = display[index];
  const instructionLanguage = sectionDisplay?.instructionLanguage;
  const issue = issues.get(step.id);
  const nextDescription = awaitingAnswers ? t("lessons.answersRequired") : undefined;
  const questions = showQuestions ? sectionDisplay?.questions ?? [] : [];
  const singleQuestion = step.singleQuestion && questions.length > 0 && !complete;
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
    if (showDetails || !currentQuestion || sectionDisplay?.mode !== "questions") return;
    reader.current?.scrollTo(0, 0);
    questionHeading.current?.focus({ preventScroll: true });
  }, [showDetails, currentQuestion, step.id, sectionDisplay?.mode, reader]);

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
    if (updateProgress({ kind: "check_answers", stepId: step.id, answers })) attempt.check();
  }

  return <StudyReaderWorkspace lesson={lesson} onBack={onBack} onEdit={onEdit} exporting={exporting} onExport={onExport}
    catalog={catalog} project={project} frame={frame} modelView={currentQuestion?.view} modelTags={modelTags}
    progressUnsaved={progressUnsaved} nextDescription={nextDescription}
    sectionNotice={sectionDisplay?.questionRef && <p className="model-status" role="status">{t("lessons.questionFileUnavailable")}</p>}>
    {!complete && instructionLanguage && <div className="lesson-instructions lesson-rich-content lesson-content-sheet" lang={instructionLanguage}
      dangerouslySetInnerHTML={{ __html: lessonHtml(step.instruction, instructionLanguage, images.urls, false) }} />}
    {!complete && presented.length > 0 && <div className="quiz-reader-questions">
      <LessonQuestions stepId={step.id} questions={presented} locale={locale} disabled={questionsDisabled} attempt={attempt} imageUrls={images.urls}
        firstQuestionIndex={currentQuestion ? questionIndex : 0} headingRef={currentQuestion ? questionHeading : undefined} />
      <div className="quiz-question-actions">
        {currentQuestion && <nav className="quiz-question-navigation" aria-label={t("lessons.questionNavigation")}>
          <button type="button" className="lesson-button" aria-label={t("lessons.previousQuestion")} disabled={questionIndex === 0}
            onClick={() => showQuestion(questions[questionIndex - 1]!.id)}>{t("lessons.previous")}</button>
          <span aria-live="polite">{t("lessons.questionPosition", { current: questionIndex + 1, total: questions.length })}</span>
          <button type="button" className="lesson-button" aria-label={t("lessons.nextQuestion")} disabled={questionIndex + 1 >= questions.length}
            onClick={() => showQuestion(questions[questionIndex + 1]!.id)}>{t("lessons.next")}</button>
        </nav>}
        <button type="button" className="lesson-button lesson-primary"
          disabled={questionsDisabled || !presented.some(question => question.canSubmit)
            || (!!currentQuestion && !attempt.checked && !attempt.selections.get(currentQuestion.id)?.length)}
          onClick={checkOrRetry}>{t(attempt.checked ? currentQuestion ? "lessons.retryQuestion" : "lessons.redoQuestions" : "lessons.check")}</button>
      </div>
    </div>}
  </StudyReaderWorkspace>;
}
