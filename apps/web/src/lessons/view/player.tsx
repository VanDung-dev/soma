import { StudyReaderWorkspace, useStudyReaderFrame, useStudyReaderProject, useStudyReaderSceneUsable } from "../../study/reader";
import type { StudyPlayerProps } from "../../study/project-workspace";
import { useMemo, useState } from "react";
import { useLanguage } from "../../i18n";
import type { Lesson } from "../../study/contract";
import { lessonSceneStep, lessonSectionDisplay } from "../../study/contract";
import { useLessonViewer } from "../../study/viewer";
import { sectionModelTags } from "../../study/model-tags";
import { lessonHtml } from "../../study/rich-text";
import { useLessonImages } from "../../study/image-context";
import { useLessonProgress } from "./progress";
import { useReadingTimer } from "./reading-timer";

export function LessonPlayer({ lesson, catalog, mode, onBack, onEdit, previewLanguage, initialStepId }: StudyPlayerProps<Lesson>) {
  const { t } = useLanguage();
  const project = useStudyReaderProject(lesson, catalog, previewLanguage);
  const { usesModel, modelIds, members, issues, locale: { language: contentLanguage, fallback } } = project;
  const images = useLessonImages();
  const [labelsVisible, setLabelsVisible] = useState(true);
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(lesson.id, mode, lesson.steps, issues, initialStepId);
  const { complete, index, reading, readingDurationMs } = playback;
  const frame = useStudyReaderFrame({ variant: "lesson", lesson, mode, initialStepId, hasSavedProgress, playback, updateProgress });
  const { step, showDetails, compact, modelCollapsed } = frame;
  const readingActive = reading && !showDetails;
  const readingRestart = useReadingTimer(step.id, readingActive, readingDurationMs, id => {
    if (id !== step.id || !readingActive) return;
    updateProgress({ kind: "read", stepId: id });
  });
  const nextDescription = reading ? t("lessons.readingRequired") : undefined;
  const scene = useMemo(() => lessonSceneStep(lesson, complete ? 0 : index), [complete, index, lesson]);
  const showStepModel = !showDetails && usesModel && !!scene;
  const modelVisible = showStepModel && (!compact || !modelCollapsed);
  const tags = useMemo(() => sectionModelTags(step), [step]);
  const labelIds = useMemo(() => !complete && labelsVisible && modelVisible ? tags.map(tag => tag.structureId) : undefined,
    [complete, labelsVisible, modelVisible, tags]);
  const sceneUsable = useStudyReaderSceneUsable(lesson, scene, catalog, members);
  const { instructionLanguage } = lessonSectionDisplay(step, contentLanguage, fallback);
  const viewer = useLessonViewer({ catalog, modelIds: usesModel ? modelIds : [], scene,
    sectionId: complete ? null : step.id, visible: modelVisible, sceneUsable, labelIds });
  return <StudyReaderWorkspace variant="lesson" lesson={lesson} mode={mode} onBack={onBack} onEdit={onEdit}
    previewLanguage={previewLanguage} catalog={catalog} project={project} frame={frame} viewer={viewer}
    showStepModel={showStepModel} modelVisible={modelVisible} sceneUsable={sceneUsable} tags={tags} visibleTags={!!labelIds?.length}
    tagToggle={!complete && tags.length ? { expanded: labelsVisible, onToggle: () => setLabelsVisible(value => !value) } : undefined}
    progressUnsaved={progressUnsaved} nextDescription={nextDescription}
    reading={{ active: readingActive, duration: readingDurationMs, restart: readingRestart }}>
    {!complete && instructionLanguage && <div className="lesson-instructions lesson-rich-content lesson-content-sheet" lang={instructionLanguage}
      dangerouslySetInnerHTML={{ __html: lessonHtml(step.instruction, instructionLanguage, images.urls, false) }} />}
  </StudyReaderWorkspace>;
}
