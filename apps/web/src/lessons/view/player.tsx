import { StudyReaderWorkspace, useStudyReaderFrame, useStudyReaderProject } from "../../study/reader";
import type { StudyPlayerProps } from "../../study/project-workspace";
import type { Lesson } from "../../study/contract";
import { lessonSectionDisplay } from "../../study/contract";
import { lessonHtml } from "../../study/rich-text";
import { useLessonImages } from "../../study/image-context";
import { useLessonProgress } from "./progress";

export function LessonPlayer({ lesson, progressId = lesson.id, catalog, onBack, onEdit, exporting, onExport }: StudyPlayerProps<Lesson>) {
  const project = useStudyReaderProject(lesson, catalog);
  const { issues, locale: { language: contentLanguage, fallback } } = project;
  const images = useLessonImages();
  const [playback, updateProgress, progressUnsaved, hasSavedProgress] = useLessonProgress(progressId, lesson.steps, issues);
  const { complete } = playback;
  const frame = useStudyReaderFrame({ variant: "lesson", lesson, hasSavedProgress, playback, updateProgress });
  const { step } = frame;
  const { instructionLanguage } = lessonSectionDisplay(step, contentLanguage, fallback);
  return <StudyReaderWorkspace variant="lesson" lesson={lesson} onBack={onBack} onEdit={onEdit} exporting={exporting} onExport={onExport}
    catalog={catalog} project={project} frame={frame} progressUnsaved={progressUnsaved}>
    {!complete && instructionLanguage && <div className="lesson-instructions lesson-rich-content lesson-content-sheet" lang={instructionLanguage}
      dangerouslySetInnerHTML={{ __html: lessonHtml(step.instruction, instructionLanguage, images.urls, false) }} />}
  </StudyReaderWorkspace>;
}
