import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Catalog } from "../../shared/catalog/types";
import { useLanguage } from "../../shared/preferences/i18n";
import { emptyLessonText, lessonPreviewIssues, lessonSceneStep, lessonText, validateLessonTargets } from "./contract";
import type { Lesson, LessonScene, LessonStep, ModelTag } from "./contract";
import { LessonReaderDetails } from "./details-reader";
import { lessonDisplayLocale } from "./locale";
import { LessonModelCanvas, LessonModelSurface } from "./model-surface";
import { ModelTags, sectionModelTags } from "./model-tags";
import type { StudyPlayback, StudyProgressAction } from "./progress";
import { lessonSectionAt, lessonSectionTitle } from "./sections";
import { useLessonViewer } from "./viewer";
import { LessonContentPanel, LessonOutlineDetails, LessonSectionList, LessonStepNavigation, StudyReaderHeader, StudyWorkspaceLayout, useStudyOutline } from "./workspace";
import type { StudyWorkspaceVariant } from "./workspace";

const readerMessages = {
  lesson: {
    untitled: "lessons.untitled", start: "lessons.start", complete: "lessons.completed", review: "lessons.review",
    read: "lessons.sectionRead", unread: "lessons.sectionUnread", empty: "lessons.noSections",
  },
  quiz: {
    untitled: "quiz.untitled", start: "quiz.start", complete: "quiz.completed", review: "quiz.review",
    read: "quiz.sectionComplete", unread: "quiz.sectionIncomplete", empty: "quiz.noSections",
  },
} as const;

export function useStudyReaderProject(lesson: Lesson, catalog: Catalog) {
  const { language } = useLanguage();
  const locale = lessonDisplayLocale(language);
  const usesModel = lesson.steps.some(step => step.kind !== "text" && step.modelIds?.length !== 0)
    && lesson.steps.some(step => step.showModel !== false && (step.kind === "text" || step.modelIds?.length !== 0));
  const modelIds = useMemo(() => catalog.lessonModels(lesson), [catalog, lesson]);
  const members = useMemo(() => [...new Set(modelIds.flatMap(id => catalog.members(id)))], [catalog, modelIds]);
  const issues = useMemo(() => lessonPreviewIssues(lesson, members, id => catalog.members(id)), [catalog, lesson, members]);
  return { locale, usesModel, modelIds, members, issues };
}

function useStudyReaderSceneUsable(lesson: Lesson, scene: ReturnType<typeof lessonSceneStep>, catalog: Catalog, members: string[]) {
  return useMemo(() => {
    if (!scene) return false;
    try {
      validateLessonTargets({ ...lesson, steps: [{ ...scene, kind: "observe" }] }, members, id => catalog.members(id));
      return true;
    } catch { return false; }
  }, [catalog, lesson, scene, members]);
}

export function useStudyReaderFrame({
  variant, lesson, hasSavedProgress, playback, updateProgress,
}: {
  variant: StudyWorkspaceVariant;
  lesson: Lesson;
  hasSavedProgress: boolean;
  playback: StudyPlayback;
  updateProgress: (action: StudyProgressAction) => boolean;
}) {
  const { complete, index, rows } = playback;
  const heading = useRef<HTMLHeadingElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const modelId = useId();
  const outline = useStudyOutline(variant, "view");
  const [modelCollapsed, setModelCollapsed] = useState(false);
  const [compact, setCompact] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(!hasSavedProgress);
  const showDetails = detailsOpen || !lesson.steps.length;
  const section = lessonSectionAt(lesson.steps, index);
  const step: LessonStep = section.step ?? { id: "study-empty", kind: "text", title: emptyLessonText, instruction: emptyLessonText };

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
    if (complete) setDetailsOpen(false);
    else move(index);
  }

  return { heading, reader, body, modelId, outline, modelCollapsed, setModelCollapsed, compact,
    showDetails, setDetailsOpen, section, step, move, openLessonSection, playback, hasSavedProgress, updateProgress };
}

export function StudyReaderWorkspace({
  variant, lesson, onBack, onEdit, exporting, onExport, catalog, project, frame,
  modelView, modelTags,
  progressUnsaved, nextDescription, sectionNotice, children, footer,
}: {
  variant: StudyWorkspaceVariant;
  lesson: Lesson;
  onBack: () => void;
  onEdit: (stepId: string | undefined, outlineOpen: boolean) => void;
  exporting: boolean;
  onExport: () => void;
  catalog: Catalog;
  project: ReturnType<typeof useStudyReaderProject>;
  frame: ReturnType<typeof useStudyReaderFrame>;
  modelView?: LessonScene["view"];
  modelTags?: readonly ModelTag[];
  progressUnsaved: boolean;
  nextDescription?: string;
  sectionNotice?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useLanguage();
  const messages = readerMessages[variant];
  const { locale, usesModel, modelIds, members, issues } = project;
  const { body, modelId, heading, reader, outline, compact, modelCollapsed, setModelCollapsed,
    showDetails, setDetailsOpen, section, step, move, openLessonSection, playback, hasSavedProgress, updateProgress } = frame;
  const { complete, index, rows, nextLocked } = playback;
  const [tagsVisible, setTagsVisible] = useState(true);
  const sectionScene = useMemo(() => lessonSceneStep(lesson, complete ? 0 : index), [lesson, complete, index]);
  const scene = useMemo(() => sectionScene && modelView ? { ...sectionScene, view: modelView } : sectionScene, [sectionScene, modelView]);
  const showStepModel = !showDetails && usesModel && !!scene;
  const modelVisible = showStepModel && (!compact || !modelCollapsed);
  const sceneUsable = useStudyReaderSceneUsable(lesson, sectionScene, catalog, members);
  const tags = useMemo(() => complete ? [] : modelTags ?? sectionModelTags(step), [complete, modelTags, step]);
  const labelIds = useMemo(() => modelVisible && sceneUsable && tagsVisible && tags.length ? tags.map(tag => tag.structureId) : undefined,
    [modelVisible, sceneUsable, tagsVisible, tags]);
  const viewer = useLessonViewer({ catalog, modelIds: usesModel ? modelIds : [], scene,
    sectionId: complete ? null : step.id, visible: modelVisible, sceneUsable, labelIds });
  const { state, ready, sceneFailed, resize, applyScene } = viewer;
  const modelMissing = modelIds.some(id => !catalog.roots.some(root => root.id === id));
  const issue = issues.get(step.id);
  const lessonTitle = lessonText(lesson.title, locale.language, locale.fallback) || t(messages.untitled);
  const sectionTitle = lessonSectionTitle(step, locale, t("lessons.untitledSection"));
  const resuming = hasSavedProgress || index > 0 || complete;
  const startLabel = !complete && resuming
    ? t("lessons.resumeSection", { title: sectionTitle })
    : t(resuming ? "lessons.continue" : messages.start);
  const author = lesson.author?.trim();

  return <StudyWorkspaceLayout mode="view" modelVisible={modelVisible} hasStep={!showDetails && !complete} bodyRef={body} onScroll={resize} modelRegionId={modelId}
    outlineControl={outline}
    background={<LessonModelCanvas viewer={viewer} className={`${variant}-model-canvas`} inactive={!modelVisible}
      busy={!modelMissing && state.building && !state.error && !sceneFailed} />}
    header={<StudyReaderHeader title={lessonTitle} lesson={lesson}
      subtitle={<span>
        {!showDetails && author && `${t("lessons.author")}: ${author} · `}
        {showDetails ? t("lessons.details") : t(complete ? messages.complete : "lessons.step", section.position)}
      </span>}
      onBack={onBack} onEdit={() => onEdit(showDetails || complete ? undefined : section.step?.id, outline.open)} exporting={exporting} onExport={onExport}
      model={showStepModel ? { id: modelId, expanded: !modelCollapsed, onToggle: () => setModelCollapsed(value => !value) } : undefined} />}
    outline={<>
      <LessonOutlineDetails current={showDetails} onSelect={() => { outline.close(); setDetailsOpen(true); }} />
      <LessonSectionList steps={lesson.steps} selected={showDetails || complete ? undefined : section.step?.id} locale={locale}
        onSelect={(_, i) => { outline.close(); move(i); }} configureRow={(_, i, title) => {
          const itemRead = rows[i]?.read;
          return { button: { title: outline.open ? undefined : title, "aria-description": t(itemRead ? messages.read : messages.unread), disabled: rows[i]?.locked },
            indicator: <span className={`${variant}-outline-status`} data-read={itemRead || undefined} aria-hidden="true" /> };
        }} />
    </>}
    scene={<LessonModelSurface viewer={viewer} disabled={!ready || !modelVisible}
      overlay={!state.error && !sceneFailed && labelIds && <ModelTags
        tags={tags} catalog={catalog} language={locale.language} fallback={locale.fallback} viewer={viewer} />}
      hud={{
        className: `${variant}-player-hud`, variant, totalSystems: modelIds.length, showProgress: !modelMissing,
        status: modelMissing ? <p className="model-status" role="status">{t("lessons.validation.target", { step: index + 1 })}</p>
          : sceneFailed ? <p className="model-status model-error" role="alert">{t("lessons.targetError")}</p>
          : undefined,
        afterStatus: !state.building && !state.error && !sceneUsable && <p className="model-status" role="status">{t("lessons.targetError")}</p>,
        actions: <>
          {tags.length > 0 && <button type="button" className={`${variant}-button`} aria-expanded={tagsVisible}
            disabled={!ready || !sceneUsable} onClick={() => setTagsVisible(value => !value)}>{t(tagsVisible ? "study.hideModelTags" : "study.showModelTags")}</button>}
          <button className={`${variant}-button ${variant}-player-reset`} disabled={!ready || !sceneUsable}
            onClick={applyScene}>{t("lessons.resetStudyScene")}</button>
        </>,
      }} />}
    document={showDetails ? <LessonContentPanel className={`${variant}-reader-details`} aria-labelledby={`${variant}-details-title`}>
      <LessonReaderDetails variant={variant} lesson={lesson} locale={locale} title={lessonTitle} ref={reader} headingRef={heading}
        actions={lesson.steps.length > 0
          ? <button type="button" className={`${variant}-button ${variant}-primary`} onClick={openLessonSection}>{startLabel}</button>
          : <p>{t(messages.empty)}</p>} />
    </LessonContentPanel> : <LessonContentPanel aria-labelledby={`${variant}-step-title`}>
      <LessonStepNavigation position={section.position}
        onPrevious={complete ? undefined : () => section.previous ? move(index - 1) : setDetailsOpen(true)}
        actions={complete
          ? <button className={`${variant}-button`} onClick={() => move(0)}>{t(messages.review)}</button>
          : <button className={`${variant}-button ${variant}-primary`} disabled={nextLocked}
            title={nextDescription} aria-description={nextDescription}
            onClick={() => updateProgress({ kind: "advance", stepId: step.id, nextStepId: section.next?.id })}>
            {t(section.next ? "lessons.next" : "lessons.finish")}
          </button>}
      />
      {progressUnsaved && <p className="model-status" role="status">{t("lessons.progressUnsaved")}</p>}
      <div className={`information-content ${variant}-reader-body`} ref={reader}>
        {complete ? <h2 id={`${variant}-step-title`} ref={heading} tabIndex={-1}>{t(messages.complete)}</h2> : <>
          <h2 id={`${variant}-step-title`} className={`${variant}-step-title`} ref={heading} tabIndex={-1}>{sectionTitle}</h2>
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
