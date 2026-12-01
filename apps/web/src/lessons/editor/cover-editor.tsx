import { useRef, useState } from "react";
import { useLanguage } from "../../i18n";
import type { Lesson } from "../shared/contract";
import { LessonCroppedImage, lessonCoverAspect, lessonLogoAspect } from "../shared/image-crop";
import { useLessonImageUrl } from "../shared/image-context";
import { LessonImageProgress } from "../shared/image-progress";
import type { LessonImageStage } from "../shared/archive";
import { LessonImageCropDialog } from "./image-crop-editor";
import { LessonImageDropzone, useLessonImageDrop } from "./image-dropzone";
import "./cover-editor.css";

export type LessonImageField = "cover" | "schoolLogo";
export type LessonImageUpload = { field: LessonImageField; stage?: LessonImageStage; error?: string };

const imageLabels = {
  cover: {
    alt: "lessons.cover", choose: "lessons.coverSelectButton", title: "lessons.editCoverTitle",
    close: "lessons.closeEditCover", change: "lessons.changeCover", remove: "lessons.removeCover",
  },
  schoolLogo: {
    alt: "lessons.schoolLogo", choose: "lessons.chooseSchoolLogo", title: "lessons.editSchoolLogo",
    close: "lessons.closeEditSchoolLogo", change: "lessons.changeSchoolLogo", remove: "lessons.removeSchoolLogo",
  },
} as const;

export function LessonImageEditor({ lesson, field, upload, disabled, onFile, onChange }: {
  lesson: Lesson;
  field: LessonImageField;
  upload?: LessonImageUpload;
  disabled: boolean;
  onFile: (field: LessonImageField, file: File) => void;
  onChange: (patch: Partial<Lesson>) => void;
}) {
  const { t } = useLanguage();
  const [modalOpen, setModalOpen] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  const logo = field === "schoolLogo";
  const cropField = logo ? "schoolLogoCrop" : "coverCrop";
  const labels = imageLabels[field];
  const path = lesson[field];
  const url = useLessonImageUrl(lesson.id, path);
  const frameAspect = logo ? lessonLogoAspect : lessonCoverAspect;
  const currentUpload = upload?.field === field ? upload : undefined;

  function handleRemove() {
    setModalOpen(false);
    onChange({ [field]: undefined, [cropField]: undefined });
    requestAnimationFrame(() => picker.current?.focus({ preventScroll: true }));
  }

  function handleFile(file: File) {
    onFile(field, file);
  }

  const { dragging: dragOver, dropProps } = useLessonImageDrop(handleFile, disabled);
  const feedback = <>
    {currentUpload?.stage && <LessonImageProgress stage={currentUpload.stage} />}
    {currentUpload?.error && <p role="alert">{t("lessons.imageAddError")} {currentUpload.error}</p>}
  </>;

  return <div className={`lesson-image-editor ${logo ? "lesson-school-logo-controls" : "lesson-cover-editor"}`}>
    {path ? (
      <div className="lesson-cover-preview-card" {...dropProps}>
        <div className={logo ? "lesson-logo-preview" : "lesson-cover"} style={{ aspectRatio: frameAspect }}>
          {url && <LessonCroppedImage src={url} crop={lesson[cropField]} alt={t(labels.alt)} frameAspect={frameAspect} />}
          <div className="lesson-cover-actions">
            <button type="button" className="lesson-button lesson-primary" onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              setModalOpen(true);
            }}>
              {t("lessons.editCover")}
            </button>
          </div>
          {dragOver && (
            <div className="lesson-cover-drop-replace" aria-hidden="true">
              <span>{t("lessons.coverDropActive")}</span>
            </div>
          )}
        </div>
      </div>
    ) : (
      <LessonImageDropzone square={logo} ref={picker} label={t(labels.alt)} action={t(labels.choose)} disabled={disabled} onFile={handleFile} />
    )}
    {!modalOpen && feedback}

    {path && <LessonImageCropDialog compact={logo} title={t(labels.title)} closeLabel={t(labels.close)}
      open={modalOpen} src={url} alt={t(labels.alt)} frameAspect={frameAspect} crop={lesson[cropField]}
      actions={{ changeLabel: t(labels.change), removeLabel: t(labels.remove), disabled,
        onFile: handleFile, onRemove: handleRemove }} feedback={feedback}
      onApply={crop => onChange({ [cropField]: crop })} onClose={() => setModalOpen(false)} />}
  </div>;
}
