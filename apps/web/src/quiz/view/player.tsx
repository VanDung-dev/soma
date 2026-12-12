import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Catalog } from "../../catalog/types";
import { useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import { LineIcon } from "../../icons";
import type { Lesson, LessonStep } from "../shared/contract";
import { emptyLessonText, lessonPreviewIssues, lessonQuestionDisplay, lessonSceneStep, lessonSectionDisplay, lessonText, validateLessonTargets } from "../shared/contract";
import { lessonDisplayLocale } from "../../study/locale";
import { lessonSectionAt, lessonSectionTitle } from "../shared/sections";
import { useLessonViewer } from "../../study/viewer";
import { LessonModelCanvas, LessonModelSurface } from "../../study/model-surface";
import { LessonQuestions, useLessonQuestionAttempt } from "./questions";
import { useLessonImages } from "../../study/image-context";
import { LessonContentPanel, LessonHeader, LessonOutlineDetails, LessonOutlinePanel, LessonSectionList, LessonStepNavigation, LessonWorkspaceLayout } from "../shared/workspace";
import { LessonReaderDetails } from "./details";
import { useLessonProgress } from "./progress";
import { displayModelTags, ModelTags, sectionModelTags } from "../../study/model-tags";

type LessonPlayerProps = {
  lesson: Lesson;
  catalog: Catalog;
  onBack: () => void;
} & (
  { mode: "preview"; onEdit: () => void; previewLanguage: Language; initialStepId?: string }
  | { mode: "view"; onEdit?: never; previewLanguage?: never; initialStepId?: never }
);

export function LessonPlayer({ lesson, catalog, mode, onBack, onEdit, previewLanguage, initialStepId }: LessonPlayerProps) {
  const { language, t } = useLanguage();
  const preview = mode === "preview";
  const locale = lessonDisplayLocale(language, previewLanguage);
  const { language: contentLanguage, fallback } = locale;
  const images = useLessonImages();
  const usesModel = lesson.steps.some(step => step.kind !== "text" && step.modelIds?.length !== 0)
    && lesson.steps.some(step => step.showModel !== false && (step.kind === "text" || step.modelIds?.length !== 0));
  const modelIds = useMemo(() => catalog.lessonModels(lesson), [catalog, lesson]);
  const modelMembers = useMemo(() => [...new Set(modelIds.flatMap(id => catalog.members(id)))], [catalog, modelIds]);
  const heading = useRef<HTMLHeadingElement>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const modelId = useId();
  const [modelCollapsed, setModelCollapsed] = useState(false);
  const [tagsVisible, setTagsVisible] = useState(true);
  const [questionBySection, setQuestionBySection] = useState(() => new Map<string, string>());
  const [compact, setCompact] = useState(false);
  const issues = useMemo(() => lessonPreviewIssues(lesson, modelMembers, id => catalog.members(id)), [catalog, lesson, modelMembers]);
  const display = useMemo(() => lesson.steps.map(step => {
    const { questions } = lessonSectionDisplay(step, contentLanguage, fallback);
    return { id: step.id, mode: "questions" as const, questionRef: step.questionRef,
      questions: questions.map(question => lessonQuestionDisplay(question, contentLanguage, fallback)) };
  }), [contentLanguage, fallback, lesson.steps]);
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(lesson.id, mode, display, issues, initialStepId);
  const { complete, index, read, rows, nextLocked, showQuestions, correctQuestions, awaitingAnswers } = playback;
  const [detailsOpen, setDetailsOpen] = useState(!initialStepId && !hasSavedProgress);
  const showDetails = detailsOpen || !lesson.steps.length;
  const section = lessonSectionAt(lesson.steps, index);
  const step: LessonStep = section.step ?? { id: "preview-empty", kind: "text", title: emptyLessonText, instruction: emptyLessonText };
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
  const sceneUsable = useMemo(() => {
    if (!sectionScene) return false;
    try {
      validateLessonTargets({ ...lesson, steps: [{ ...sectionScene, kind: "observe" }] }, modelMembers, id => catalog.members(id));
      return true;
    } catch { return false; }
  }, [catalog, lesson, sectionScene, modelMembers]);
  const tags = useMemo(() => {
    if (complete) return [];
    const visible = new Map(sectionModelTags(step).map(tag => [tag.structureId, tag]));
    for (const tag of currentQuestion?.notes ?? []) {
      if (currentQuestion?.notesAfterCheck && !attempt.checked) visible.delete(tag.structureId);
      else visible.set(tag.structureId, tag);
    }
    return displayModelTags([...visible.values()], catalog, contentLanguage, fallback);
  }, [complete, step, currentQuestion, attempt.checked, catalog, contentLanguage, fallback]);
  const tagsAvailable = modelVisible && sceneUsable && tags.length > 0;
  const tagIds = useMemo(() => tagsAvailable && tagsVisible ? tags.map(tag => tag.structureId) : undefined,
    [tagsAvailable, tagsVisible, tags]);
  const questionsDisabled = !preview && !!issue;
  const viewer = useLessonViewer({ catalog, modelIds: usesModel ? modelIds : [], scene,
    sectionId: complete ? null : step.id, visible: modelVisible, sceneUsable, labelIds: tagIds });
  const { state, ready, sceneFailed, resize, applyScene } = viewer;
  const modelMissing = modelIds.some(id => !catalog.roots.some(root => root.id === id));

  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCompact(entry.contentRect.width <= 856);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reader.current) reader.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [index, complete, showDetails]);

  useEffect(() => {
    if (showDetails || !currentQuestion) return;
    reader.current?.scrollTo(0, 0);
    questionHeading.current?.focus({ preventScroll: true });
  }, [showDetails, currentQuestion, step.id]);

  function move(next: number) {
    if (rows[next]?.locked) return;
    if (updateProgress({ kind: "jump", stepId: lesson.steps[next]?.id })) setDetailsOpen(false);
  }

  function openLessonSection() {
    if (preview || complete) setDetailsOpen(false);
    else move(index);
  }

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

  const hasStep = !showDetails && !complete;
  const lessonTitle = lessonText(lesson.title, contentLanguage, fallback) || t("quiz.untitled");
  const sectionTitle = lessonSectionTitle(step, locale, t("lessons.untitledSection"));
  const resuming = hasSavedProgress || index > 0 || complete;
  const startLabel = !preview && !complete && resuming
    ? t("lessons.resumeSection", { title: sectionTitle })
    : t(resuming ? "lessons.continue" : "quiz.start");
  const author = lesson.author?.trim();
  return <LessonWorkspaceLayout mode={mode} modelVisible={modelVisible} hasStep={hasStep} bodyRef={body} onScroll={resize} modelRegionId={modelId}
    background={<LessonModelCanvas viewer={viewer} className="quiz-model-canvas" inactive={!modelVisible}
      busy={!modelMissing && state.building && !state.error && !sceneFailed} />}
    header={<LessonHeader title={lessonTitle} lesson={lesson}
      subtitle={<span>
        {!showDetails && author && `${t("lessons.author")}: ${author} · `}
        {preview && `${t("lessons.draftPreview")} · `}
        {showDetails ? t("lessons.details") : t(complete ? "quiz.completed" : "lessons.step", section.position)}
      </span>}
      onBack={() => onBack()}
      actions={<>
        {showStepModel && <button className="controls-info quiz-player-model-toggle" aria-controls={modelId} aria-expanded={!modelCollapsed}
          aria-label={t(modelCollapsed ? "lessons.showModel" : "lessons.hideModel")} title={t(modelCollapsed ? "lessons.showModel" : "lessons.hideModel")}
          onClick={() => setModelCollapsed(value => !value)}><LineIcon name="sidebar" size={18} /></button>}
        {onEdit && <button className="quiz-button quiz-primary" onClick={onEdit} aria-label={t("lessons.backEditor")}>
          <span className="quiz-action-full">{t("lessons.edit")}</span><span className="quiz-action-short">{t("lessons.editShort")}</span>
        </button>}
      </>} />}
    outline={<LessonOutlinePanel>
      <LessonOutlineDetails current={showDetails} onSelect={() => setDetailsOpen(true)} />
      <LessonSectionList steps={lesson.steps} selected={showDetails || complete ? undefined : section.step?.id} locale={locale}
        onSelect={(_, i) => move(i)} configureRow={(_, i) => {
          const itemRead = rows[i]?.read;
          return { button: { "aria-description": t(itemRead ? "quiz.sectionComplete" : "quiz.sectionIncomplete"), disabled: rows[i]?.locked },
            indicator: <span className="quiz-outline-status" data-read={itemRead || undefined} aria-hidden="true" /> };
        }} />
    </LessonOutlinePanel>}
    scene={<LessonModelSurface viewer={viewer} disabled={!ready || !modelVisible}
      overlay={tagIds && !state.error && !sceneFailed && <ModelTags tags={tags} viewer={viewer} />}
      hud={{
      className: "quiz-player-hud", variant: "quiz", totalSystems: modelIds.length, showProgress: !modelMissing,
      status: modelMissing ? <p className="model-status" role="status">{t("lessons.validation.target", { step: index + 1 })}</p>
        : sceneFailed ? <p className="model-status model-error" role="alert">{t("lessons.targetError")}</p>
        : undefined,
      afterStatus: !state.building && !state.error && !sceneUsable && <p className="model-status" role="status">{t("lessons.targetError")}</p>,
      actions: <>
        {tagsAvailable && <button type="button" className="quiz-button" aria-expanded={tagsVisible} disabled={!ready}
          onClick={() => setTagsVisible(value => !value)}>{t(tagsVisible ? "study.hideModelTags" : "study.showModelTags")}</button>}
        <button className="quiz-button quiz-player-reset" disabled={!ready || !sceneUsable}
          onClick={applyScene}>{t("lessons.resetStudyScene")}</button>
      </>,
    }} />}
    document={showDetails ? <LessonContentPanel className="quiz-reader-details" aria-labelledby="quiz-details-title">
        <LessonReaderDetails lesson={lesson} locale={locale}
          title={lessonTitle} ref={reader} headingRef={heading}
          actions={lesson.steps.length > 0 ? <button type="button" className="quiz-button quiz-primary" onClick={openLessonSection}>
            {startLabel}
          </button> : <>
            <p>{t("quiz.noSections")}</p>
            <button type="button" className="quiz-button quiz-primary" onClick={() => (onEdit ?? onBack)()}>{t("lessons.continueEditing")}</button>
          </>} />
      </LessonContentPanel> : <LessonContentPanel aria-labelledby="quiz-step-title">
        <LessonStepNavigation position={section.position}
          onPrevious={complete ? undefined : () => section.previous ? move(index - 1) : setDetailsOpen(true)}
          actions={complete
              ? <button className="quiz-button" onClick={() => move(0)}>{t("quiz.review")}</button>
              : <button className="quiz-button quiz-primary" disabled={nextLocked}
                data-read={read || undefined}
                title={nextDescription} aria-description={nextDescription} onClick={() => {
                if (section.next) move(index + 1);
                else updateProgress({ kind: "finish" });
              }}>{t(section.next ? "lessons.next" : "lessons.finish")}</button>}
          />
        {progressUnsaved && <p className="model-status" role="status">{t("lessons.progressUnsaved")}</p>}
        <div className="information-content quiz-reader-body" ref={reader}>
        {complete ? <>
          <h2 id="quiz-step-title" ref={heading} tabIndex={-1}>{t("quiz.completed")}</h2>
        </> : <>
        <h2 id="quiz-step-title" className="quiz-step-title" ref={heading} tabIndex={-1}
          lang={previewLanguage && step.title[previewLanguage].trim() ? previewLanguage : undefined}>
          {sectionTitle}
        </h2>
        {step.sceneRef && <p className="model-status" role="status">{t("lessons.sceneFileUnavailable")}</p>}
        {step.questionRef && <p className="model-status" role="status">{t("lessons.questionFileUnavailable")}</p>}
        {issue && <p className="model-status quiz-preview-issue" role="status">{t(`lessons.validation.${issue.reason}`, { step: issue.step })}</p>}
        </>}
        <div className="quiz-reader-questions" hidden={complete || !questions.length}>
          <LessonQuestions stepId={step.id} questions={presented} locale={locale} disabled={questionsDisabled} attempt={attempt} imageUrls={images.urls}
            firstQuestionIndex={currentQuestion ? questionIndex : 0} headingRef={currentQuestion ? questionHeading : undefined} />
        </div>
        </div>
        {!complete && presented.length > 0 && <div className="quiz-question-actions">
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
        </div>}
      </LessonContentPanel>}
  />;
}
