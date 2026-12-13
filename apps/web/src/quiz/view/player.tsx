import { StudyReaderWorkspace, useStudyReaderFrame, useStudyReaderProject, useStudyReaderSceneUsable } from "../../study/reader";
import type { StudyPlayerProps } from "../../study/project-workspace";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../i18n";
import type { Lesson } from "../shared/contract";
import { lessonQuestionDisplay, lessonSceneStep, lessonSectionDisplay } from "../shared/contract";
import { useLessonViewer } from "../../study/viewer";
import { LessonQuestions, useLessonQuestionAttempt } from "./questions";
import { useLessonImages } from "../../study/image-context";
import { useLessonProgress } from "./progress";
import { sectionModelTags } from "../../study/model-tags";

export function LessonPlayer({ lesson, catalog, mode, onBack, onEdit, previewLanguage, initialStepId }: StudyPlayerProps<Lesson>) {
  const { t } = useLanguage();
  const preview = mode === "preview";
  const project = useStudyReaderProject(lesson, catalog, previewLanguage);
  const { locale, usesModel, modelIds, members, issues } = project;
  const { language: contentLanguage, fallback } = locale;
  const images = useLessonImages();
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const [tagsVisible, setTagsVisible] = useState(true);
  const [questionBySection, setQuestionBySection] = useState(() => new Map<string, string>());
  const display = useMemo(() => lesson.steps.map(step => {
    const { questions } = lessonSectionDisplay(step, contentLanguage, fallback);
    return { id: step.id, mode: "questions" as const, questionRef: step.questionRef,
      questions: questions.map(question => lessonQuestionDisplay(question, contentLanguage, fallback)) };
  }), [contentLanguage, fallback, lesson.steps]);
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(lesson.id, mode, display, issues, initialStepId);
  const { complete, index, showQuestions, correctQuestions, awaitingAnswers } = playback;
  const frame = useStudyReaderFrame({ variant: "quiz", lesson, mode, initialStepId, hasSavedProgress, playback, updateProgress });
  const { step, showDetails, compact, modelCollapsed, reader } = frame;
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
  const sectionScene = useMemo(() => lessonSceneStep(lesson, complete ? 0 : index), [complete, index, lesson]);
  const questionView = currentQuestion?.view;
  const scene = useMemo(() => sectionScene && questionView ? { ...sectionScene, view: questionView } : sectionScene, [sectionScene, questionView]);
  const showStepModel = !showDetails && usesModel && !!scene;
  const modelVisible = showStepModel && (!compact || !modelCollapsed);
  const sceneUsable = useStudyReaderSceneUsable(lesson, sectionScene, catalog, members);
  const tags = useMemo(() => {
    if (complete) return [];
    const visible = new Map(sectionModelTags(step).map(tag => [tag.structureId, tag]));
    for (const tag of currentQuestion?.notes ?? []) {
      if (currentQuestion?.notesAfterCheck && !attempt.checked) visible.delete(tag.structureId);
      else visible.set(tag.structureId, tag);
    }
    return [...visible.values()];
  }, [complete, step, currentQuestion, attempt.checked]);
  const tagsAvailable = modelVisible && sceneUsable && tags.length > 0;
  const tagIds = useMemo(() => tagsAvailable && tagsVisible ? tags.map(tag => tag.structureId) : undefined,
    [tagsAvailable, tagsVisible, tags]);
  const questionsDisabled = !preview && !!issue;
  const viewer = useLessonViewer({ catalog, modelIds: usesModel ? modelIds : [], scene,
    sectionId: complete ? null : step.id, visible: modelVisible, sceneUsable, labelIds: tagIds });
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

  return <StudyReaderWorkspace variant="quiz" lesson={lesson} mode={mode} onBack={onBack} onEdit={onEdit}
    previewLanguage={previewLanguage} catalog={catalog} project={project} frame={frame} viewer={viewer}
    showStepModel={showStepModel} modelVisible={modelVisible} sceneUsable={sceneUsable} tags={tags} visibleTags={!!tagIds?.length}
    tagToggle={tagsAvailable ? { expanded: tagsVisible, onToggle: () => setTagsVisible(value => !value) } : undefined}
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
