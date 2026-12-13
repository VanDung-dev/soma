import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Catalog } from "../catalog/types";
import { useLanguage } from "../i18n";
import type { Language } from "../i18n";
import { emptyLessonText, lessonPreviewIssues, lessonText, validateLessonTargets } from "./contract";
import type { Lesson, LessonStep, ModelTag, lessonSceneStep } from "./contract";
import { LessonReaderDetails } from "./details-reader";
import { lessonDisplayLocale } from "./locale";
import { LessonModelCanvas, LessonModelSurface } from "./model-surface";
import { ModelTags } from "./model-tags";
import type { StudyPlayback, StudyProgressAction } from "./progress";
import type { LessonReaderMode } from "./screen";
import { lessonSectionAt, lessonSectionTitle } from "./sections";
import type { useLessonViewer } from "./viewer";
import { LessonContentPanel, LessonOutlineDetails, LessonSectionList, LessonStepNavigation, StudyReaderHeader, StudyWorkspaceLayout, useStudyOutline } from "./workspace";
import type { StudyWorkspaceVariant } from "./workspace";

const readerMessages = {
  lesson: {
    untitled: "lessons.untitled", start: "lessons.start", complete: "lessons.completed", review: "lessons.review",
    read: "lessons.sectionRead", unread: "lessons.sectionUnread", empty: "lessons.previewNoContent",
  },
  quiz: {
    untitled: "quiz.untitled", start: "quiz.start", complete: "quiz.completed", review: "quiz.review",
    read: "quiz.sectionComplete", unread: "quiz.sectionIncomplete", empty: "quiz.noSections",
  },
} as const;

export function useStudyReaderProject(lesson: Lesson, catalog: Catalog, previewLanguage?: Language) {
  const { language } = useLanguage();
  const locale = lessonDisplayLocale(language, previewLanguage);
  const usesModel = lesson.steps.some(step => step.kind !== "text" && step.modelIds?.length !== 0)
    && lesson.steps.some(step => step.showModel !== false && (step.kind === "text" || step.modelIds?.length !== 0));
  const modelIds = useMemo(() => catalog.lessonModels(lesson), [catalog, lesson]);
  const members = useMemo(() => [...new Set(modelIds.flatMap(id => catalog.members(id)))], [catalog, modelIds]);
  const issues = useMemo(() => lessonPreviewIssues(lesson, members, id => catalog.members(id)), [catalog, lesson, members]);
  return { locale, usesModel, modelIds, members, issues };
}

export function useStudyReaderSceneUsable(lesson: Lesson, scene: ReturnType<typeof lessonSceneStep>, catalog: Catalog, members: string[]) {
  return useMemo(() => {
    if (!scene) return false;
    try {
      validateLessonTargets({ ...lesson, steps: [{ ...scene, kind: "observe" }] }, members, id => catalog.members(id));
      return true;
    } catch { return false; }
  }, [catalog, lesson, scene, members]);
}

export function useStudyReaderFrame({
  variant, lesson, mode, initialStepId, hasSavedProgress, playback, updateProgress,
}: {
  variant: StudyWorkspaceVariant;
  lesson: Lesson;
  mode: LessonReaderMode;
  initialStepId?: string;
  hasSavedProgress: boolean;
  playback: StudyPlayback;
  updateProgress: (action: StudyProgressAction) => boolean;
}) {
  const { complete, index, rows } = playback;
  const preview = mode === "preview";
  const heading = useRef<HTMLHeadingElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const modelId = useId();
  const outline = useStudyOutline(variant, mode);
  const [modelCollapsed, setModelCollapsed] = useState(false);
  const [compact, setCompact] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(!initialStepId && !hasSavedProgress);
  const showDetails = detailsOpen || !lesson.steps.length;
  const section = lessonSectionAt(lesson.steps, index);
  const step: LessonStep = section.step ?? { id: "preview-empty", kind: "text", title: emptyLessonText, instruction: emptyLessonText };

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

  return { preview, heading, reader, body, modelId, outline, modelCollapsed, setModelCollapsed, compact,
    showDetails, setDetailsOpen, section, step, move, openLessonSection, playback, hasSavedProgress, updateProgress };
}

export function StudyReaderWorkspace({
  variant, lesson, mode, onBack, onEdit, previewLanguage, catalog, project, frame,
  viewer, showStepModel, modelVisible, sceneUsable, tags, visibleTags, tagToggle,
  progressUnsaved, nextDescription, reading, sectionNotice, children, footer,
}: {
  variant: StudyWorkspaceVariant;
  lesson: Lesson;
  mode: LessonReaderMode;
  onBack: () => void;
  onEdit?: () => void;
  previewLanguage?: Language;
  catalog: Catalog;
  project: ReturnType<typeof useStudyReaderProject>;
  frame: ReturnType<typeof useStudyReaderFrame>;
  viewer: ReturnType<typeof useLessonViewer>;
  showStepModel: boolean;
  modelVisible: boolean;
  sceneUsable: boolean;
  tags: readonly ModelTag[];
  visibleTags: boolean;
  tagToggle?: { expanded: boolean; onToggle: () => void };
  progressUnsaved: boolean;
  nextDescription?: string;
  reading?: { restart: number; active: boolean; duration: number };
  sectionNotice?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useLanguage();
  const messages = readerMessages[variant];
  const { locale, modelIds, issues } = project;
  const { preview, body, modelId, heading, reader, outline, modelCollapsed, setModelCollapsed,
    showDetails, setDetailsOpen, section, step, move, openLessonSection, playback, hasSavedProgress, updateProgress } = frame;
  const { complete, index, read, rows, nextLocked } = playback;
  const { state, ready, sceneFailed, resize, applyScene } = viewer;
  const modelMissing = modelIds.some(id => !catalog.roots.some(root => root.id === id));
  const issue = issues.get(step.id);
  const lessonTitle = lessonText(lesson.title, locale.language, locale.fallback) || t(messages.untitled);
  const sectionTitle = lessonSectionTitle(step, locale, t("lessons.untitledSection"));
  const resuming = hasSavedProgress || index > 0 || complete;
  const startLabel = !preview && !complete && resuming
    ? t("lessons.resumeSection", { title: sectionTitle })
    : t(resuming ? "lessons.continue" : messages.start);
  const author = lesson.author?.trim();

  return <StudyWorkspaceLayout mode={mode} modelVisible={modelVisible} hasStep={!showDetails && !complete} bodyRef={body} onScroll={resize} modelRegionId={modelId}
    outlineControl={outline}
    background={<LessonModelCanvas viewer={viewer} className={`${variant}-model-canvas`} inactive={!modelVisible}
      busy={!modelMissing && state.building && !state.error && !sceneFailed} />}
    header={<StudyReaderHeader title={lessonTitle} lesson={lesson}
      subtitle={<span>
        {!showDetails && author && `${t("lessons.author")}: ${author} · `}
        {preview && `${t("lessons.draftPreview")} · `}
        {showDetails ? t("lessons.details") : t(complete ? messages.complete : "lessons.step", section.position)}
      </span>}
      onBack={onBack} onEdit={onEdit}
      model={showStepModel ? { id: modelId, expanded: !modelCollapsed, onToggle: () => setModelCollapsed(value => !value) } : undefined} />}
    outline={<>
      <LessonOutlineDetails current={showDetails} onSelect={() => { outline.close(); setDetailsOpen(true); }} />
      <LessonSectionList steps={lesson.steps} selected={showDetails || complete ? undefined : section.step?.id} locale={locale}
        onSelect={(_, i) => { outline.close(); move(i); }} configureRow={(_, i) => {
          const itemRead = rows[i]?.read;
          return { button: { "aria-description": t(itemRead ? messages.read : messages.unread), disabled: rows[i]?.locked },
            indicator: <span className={`${variant}-outline-status`} data-read={itemRead || undefined} aria-hidden="true" /> };
        }} />
    </>}
    scene={<LessonModelSurface viewer={viewer} disabled={!ready || !modelVisible}
      overlay={!state.error && !sceneFailed && visibleTags && <ModelTags
        tags={tags} catalog={catalog} language={locale.language} fallback={locale.fallback} viewer={viewer} />}
      hud={{
        className: `${variant}-player-hud`, variant, totalSystems: modelIds.length, showProgress: !modelMissing,
        status: modelMissing ? <p className="model-status" role="status">{t("lessons.validation.target", { step: index + 1 })}</p>
          : sceneFailed ? <p className="model-status model-error" role="alert">{t("lessons.targetError")}</p>
          : undefined,
        afterStatus: !state.building && !state.error && !sceneUsable && <p className="model-status" role="status">{t("lessons.targetError")}</p>,
        actions: <>
          {tagToggle && <button type="button" className={`${variant}-button`} aria-expanded={tagToggle.expanded}
            disabled={!ready || !sceneUsable} onClick={tagToggle.onToggle}>{t(tagToggle.expanded ? "study.hideModelTags" : "study.showModelTags")}</button>}
          <button className={`${variant}-button ${variant}-player-reset`} disabled={!ready || !sceneUsable}
            onClick={applyScene}>{t("lessons.resetStudyScene")}</button>
        </>,
      }} />}
    document={showDetails ? <LessonContentPanel className={`${variant}-reader-details`} aria-labelledby={`${variant}-details-title`}>
      <LessonReaderDetails variant={variant} lesson={lesson} locale={locale} title={lessonTitle} ref={reader} headingRef={heading}
        actions={lesson.steps.length > 0 ? <button type="button" className={`${variant}-button ${variant}-primary`} onClick={openLessonSection}>{startLabel}</button> : <>
          <p>{t(messages.empty)}</p>
          <button type="button" className={`${variant}-button ${variant}-primary`} onClick={() => (onEdit ?? onBack)()}>{t("lessons.continueEditing")}</button>
        </>} />
    </LessonContentPanel> : <LessonContentPanel aria-labelledby={`${variant}-step-title`}>
      <LessonStepNavigation position={section.position}
        onPrevious={complete ? undefined : () => section.previous ? move(index - 1) : setDetailsOpen(true)}
        actions={complete
          ? <button className={`${variant}-button`} onClick={() => move(0)}>{t(messages.review)}</button>
          : <button key={reading?.restart} className={`${variant}-button ${variant}-primary`} disabled={nextLocked}
            data-reading={reading?.active || undefined} data-read={read || undefined}
            style={reading?.active ? { animationDuration: `${reading.duration}ms` } : undefined}
            title={nextDescription} aria-description={nextDescription} onClick={() => {
              if (section.next) move(index + 1);
              else updateProgress({ kind: "finish" });
            }}>{t(section.next ? "lessons.next" : "lessons.finish")}</button>}
      />
      {progressUnsaved && <p className="model-status" role="status">{t("lessons.progressUnsaved")}</p>}
      <div className={`information-content ${variant}-reader-body`} ref={reader}>
        {complete ? <h2 id={`${variant}-step-title`} ref={heading} tabIndex={-1}>{t(messages.complete)}</h2> : <>
          <h2 id={`${variant}-step-title`} className={`${variant}-step-title`} ref={heading} tabIndex={-1}
            lang={previewLanguage && step.title[previewLanguage].trim() ? previewLanguage : undefined}>{sectionTitle}</h2>
          {step.sceneRef && <p className="model-status" role="status">{t("lessons.sceneFileUnavailable")}</p>}
          {sectionNotice}
          {issue && <p className={`model-status ${variant}-preview-issue`} role="status">{t(`lessons.validation.${issue.reason}`, { step: issue.step })}</p>}
        </>}
        {children}
      </div>
      {footer}
    </LessonContentPanel>}
  />;
}
