import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Catalog } from "../../catalog/types";
import { useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import { LineIcon } from "../../icons";
import type { Lesson, LessonStep } from "../shared/contract";
import { emptyLessonText, lessonPreviewIssues, lessonQuestionDisplay, lessonSceneStep, lessonSectionDisplay, lessonText, validateLessonTargets } from "../shared/contract";
import { lessonDisplayLocale } from "../shared/locale";
import { lessonSectionAt, lessonSectionTitle } from "../shared/sections";
import { useLessonViewer } from "../shared/viewer";
import { LessonModelCanvas, LessonModelSurface } from "../shared/model-surface";
import { LessonQuestions, useLessonQuestionAttempt } from "./questions";
import { lessonHtml } from "../shared/rich-text";
import { useLessonImages } from "../shared/image-context";
import { LessonContentPanel, LessonHeader, LessonOutlineDetails, LessonOutlinePanel, LessonSectionList, LessonStepNavigation, LessonWorkspaceLayout } from "../shared/workspace";
import { LessonReaderDetails } from "./details";
import { useLessonProgress } from "./progress";
import { useReadingTimer } from "./reading-timer";

type LessonPlayerProps = {
  lesson: Lesson;
  catalog: Catalog;
  onBack: () => void;
} & (
  { mode: "preview"; onEdit: () => void; previewLanguage: Language; initialStepId?: string; studyVisible?: never }
  | { mode: "view"; onEdit?: never; previewLanguage?: never; initialStepId?: never; studyVisible: boolean }
);

export function LessonPlayer({ lesson, catalog, mode, onBack, onEdit, previewLanguage, initialStepId, studyVisible = true }: LessonPlayerProps) {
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
  const reader = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const modelId = useId();
  const [modelCollapsed, setModelCollapsed] = useState(false);
  const [compact, setCompact] = useState(false);
  const issues = useMemo(() => lessonPreviewIssues(lesson, modelMembers, id => catalog.members(id)), [catalog, lesson, modelMembers]);
  const display = useMemo(() => lesson.steps.map(step => {
    const { instructionLanguage, questions } = lessonSectionDisplay(step, contentLanguage, fallback);
    return { id: step.id, mode: step.mode, questionRef: step.questionRef, instructionLanguage,
      questions: questions.map(question => lessonQuestionDisplay(question, contentLanguage, fallback)) };
  }), [contentLanguage, fallback, lesson.steps]);
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(lesson.id, mode, display, issues, initialStepId);
  const { complete, index, read, reading, readingDurationMs, rows, nextLocked, showQuestions, correctQuestions, awaitingAnswers } = playback;
  const [detailsOpen, setDetailsOpen] = useState(!initialStepId && !hasSavedProgress);
  const showDetails = detailsOpen || !lesson.steps.length;
  const section = lessonSectionAt(lesson.steps, index);
  const step: LessonStep = section.step ?? { id: "preview-empty", kind: "text", title: emptyLessonText, instruction: emptyLessonText };
  const issue = issues.get(step.id);
  const readingActive = reading && studyVisible && !showDetails;
  const readingRestart = useReadingTimer(step.id, readingActive, readingDurationMs, id => {
    if (id !== step.id || !readingActive) return;
    updateProgress({ kind: "read", stepId: id });
  });
  const nextDescription = reading ? t("lessons.readingRequired")
    : awaitingAnswers ? t("lessons.answersRequired") : undefined;
  const scene = useMemo(() => lessonSceneStep(lesson, complete ? 0 : index), [complete, index, lesson]);
  const showStepModel = !showDetails && usesModel && !!scene;
  const modelVisible = showStepModel && (!compact || !modelCollapsed);
  const sceneUsable = useMemo(() => {
    if (!scene) return false;
    try {
      validateLessonTargets({ ...lesson, steps: [{ ...scene, kind: "observe" }] }, modelMembers, id => catalog.members(id));
      return true;
    } catch { return false; }
  }, [catalog, lesson, scene, modelMembers]);
  const questions = showQuestions ? display[index]?.questions ?? [] : [];
  const attempt = useLessonQuestionAttempt(step.id, questions, correctQuestions);
  const questionsDisabled = !preview && !!issue;
  const instructionLanguage = display[index]?.instructionLanguage;
  const viewer = useLessonViewer({ catalog, modelIds: usesModel ? modelIds : [], scene,
    sectionId: complete ? null : step.id, visible: modelVisible, sceneUsable });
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

  function move(next: number) {
    if (rows[next]?.locked) return;
    if (updateProgress({ kind: "jump", stepId: lesson.steps[next]?.id })) setDetailsOpen(false);
  }

  function openLessonSection() {
    if (preview || complete) setDetailsOpen(false);
    else move(index);
  }

  function checkOrRetry() {
    if (attempt.checked) {
      updateProgress({ kind: "reset_answers", stepId: step.id });
      attempt.reset();
      return;
    }
    const answers = questions.filter(question => question.canSubmit).map(({ id, answerIds }) => ({
      questionId: id, answerIds, choiceIds: attempt.selections.get(id) ?? [],
    }));
    updateProgress({ kind: "check_answers", stepId: step.id, answers });
    attempt.check();
  }

  const hasStep = !showDetails && !complete;
  const lessonTitle = lessonText(lesson.title, contentLanguage, fallback) || t("lessons.untitled");
  const sectionTitle = lessonSectionTitle(step, locale, t("lessons.untitledSection"));
  const resuming = hasSavedProgress || index > 0 || complete;
  const startLabel = !preview && !complete && resuming
    ? t("lessons.resumeSection", { title: sectionTitle })
    : t(resuming ? "lessons.continue" : "lessons.start");
  const author = lesson.author?.trim();
  return <LessonWorkspaceLayout mode={mode} modelVisible={modelVisible} hasStep={hasStep} bodyRef={body} onScroll={resize} modelRegionId={modelId}
    background={<LessonModelCanvas viewer={viewer} className="lesson-model-canvas" inactive={!modelVisible}
      busy={!modelMissing && state.building && !state.error && !sceneFailed} />}
    header={<LessonHeader title={lessonTitle} lesson={lesson}
      subtitle={<span>
        {!showDetails && author && `${t("lessons.author")}: ${author} · `}
        {preview && `${t("lessons.draftPreview")} · `}
        {showDetails ? t("lessons.details") : t(complete ? "lessons.completed" : "lessons.step", section.position)}
      </span>}
      onBack={() => onBack()}
      actions={<>
        {showStepModel && <button className="controls-info lesson-player-model-toggle" aria-controls={modelId} aria-expanded={!modelCollapsed}
          aria-label={t(modelCollapsed ? "lessons.showModel" : "lessons.hideModel")} title={t(modelCollapsed ? "lessons.showModel" : "lessons.hideModel")}
          onClick={() => setModelCollapsed(value => !value)}><LineIcon name="sidebar" size={18} /></button>}
        {onEdit && <button className="lesson-button lesson-primary" onClick={onEdit} aria-label={t("lessons.backEditor")}>
          <span className="lesson-action-full">{t("lessons.edit")}</span><span className="lesson-action-short">{t("lessons.editShort")}</span>
        </button>}
      </>} />}
    outline={<LessonOutlinePanel>
      <LessonOutlineDetails current={showDetails} onSelect={() => setDetailsOpen(true)} />
      <LessonSectionList steps={lesson.steps} selected={showDetails || complete ? undefined : section.step?.id} locale={locale}
        onSelect={(_, i) => move(i)} configureRow={(_, i) => {
          const itemRead = rows[i]?.read;
          return { button: { "aria-description": t(itemRead ? "lessons.sectionRead" : "lessons.sectionUnread"), disabled: rows[i]?.locked },
            indicator: <span className="lesson-outline-status" data-read={itemRead || undefined} aria-hidden="true" /> };
        }} />
    </LessonOutlinePanel>}
    scene={<LessonModelSurface viewer={viewer} disabled={!ready || !modelVisible} hud={{
      className: "lesson-player-hud", totalSystems: modelIds.length, showProgress: !modelMissing,
      status: modelMissing ? <p className="model-status" role="status">{t("lessons.validation.target", { step: index + 1 })}</p>
        : sceneFailed ? <p className="model-status model-error" role="alert">{t("lessons.targetError")}</p>
        : undefined,
      afterStatus: !state.building && !state.error && !sceneUsable && <p className="model-status" role="status">{t("lessons.targetError")}</p>,
      actions: <button className="lesson-button lesson-player-reset" disabled={!ready || !sceneUsable}
        onClick={applyScene}>{t("lessons.resetStudyScene")}</button>,
    }} />}
    document={showDetails ? <LessonContentPanel className="lesson-reader-details" aria-labelledby="lesson-details-title">
        <LessonReaderDetails lesson={lesson} locale={locale}
          title={lessonTitle} ref={reader} headingRef={heading}
          actions={lesson.steps.length > 0 ? <button type="button" className="lesson-button lesson-primary" onClick={openLessonSection}>
            {startLabel}
          </button> : <>
            <p>{t("lessons.previewNoContent")}</p>
            <button type="button" className="lesson-button lesson-primary" onClick={() => (onEdit ?? onBack)()}>{t("lessons.continueEditing")}</button>
          </>} />
      </LessonContentPanel> : <LessonContentPanel aria-labelledby="lesson-step-title">
        <LessonStepNavigation position={section.position}
          onPrevious={complete ? undefined : () => section.previous ? move(index - 1) : setDetailsOpen(true)}
          actions={complete
              ? <button className="lesson-button" onClick={() => move(0)}>{t("lessons.review")}</button>
              : <button key={readingRestart} className="lesson-button lesson-primary" disabled={nextLocked}
                data-reading={readingActive || undefined} data-read={read || undefined}
                style={readingActive ? { animationDuration: `${readingDurationMs}ms` } : undefined}
                title={nextDescription} aria-description={nextDescription} onClick={() => {
                if (section.next) move(index + 1);
                else updateProgress({ kind: "finish" });
              }}>{t(section.next ? "lessons.next" : "lessons.finish")}</button>}
          />
        {progressUnsaved && <p className="model-status" role="status">{t("lessons.progressUnsaved")}</p>}
        <div className="information-content lesson-reader-body" ref={reader}>
        {complete ? <>
          <h2 id="lesson-step-title" ref={heading} tabIndex={-1}>{t("lessons.completed")}</h2>
        </> : <>
        <h2 id="lesson-step-title" className="lesson-step-title" ref={heading} tabIndex={-1}
          lang={previewLanguage && step.title[previewLanguage].trim() ? previewLanguage : undefined}>
          {sectionTitle}
        </h2>
        {step.sceneRef && <p className="model-status" role="status">{t("lessons.sceneFileUnavailable")}</p>}
        {step.questionRef && <p className="model-status" role="status">{t("lessons.questionFileUnavailable")}</p>}
        {issue && <p className="model-status lesson-preview-issue" role="status">{t(`lessons.validation.${issue.reason}`, { step: issue.step })}</p>}
        {instructionLanguage && <div className="lesson-instructions lesson-rich-content lesson-content-sheet" lang={instructionLanguage}
          dangerouslySetInnerHTML={{ __html: lessonHtml(step.instruction, instructionLanguage, images.urls, false) }} />}
        </>}
        <div className="lesson-reader-questions" hidden={complete || !questions.length}>
          <LessonQuestions stepId={step.id} questions={questions} locale={locale} disabled={questionsDisabled} attempt={attempt} />
        </div>
        </div>
        {!complete && questions.length > 0 && <div className="lesson-question-actions">
          <button type="button" className="lesson-button lesson-primary"
            disabled={questionsDisabled || !questions.some(question => question.canSubmit)}
            onClick={checkOrRetry}>{t(attempt.checked ? "lessons.redoQuestions" : "lessons.check")}</button>
        </div>}
      </LessonContentPanel>}
  />;
}
