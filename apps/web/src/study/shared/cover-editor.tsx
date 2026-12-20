import type { StudyWorkspaceVariant } from "./workspace";
import { useRef, useState } from "react";
import { useLanguage } from "../../shared/preferences/i18n";
import type { Lesson } from "./contract";
import { LessonMediaFrame, useLessonMedia } from "./cover";
import type { LessonImageField, LessonMediaPatch } from "./image-crop";
import { LessonImageProgress } from "./image-progress";
import type { LessonImageUpload } from "./cover-upload";
import { LessonImageCropDialog } from "./image-crop-editor";
import { LessonImageDropzone, useLessonImageDrop } from "./image-dropzone";
import "./cover-editor.css";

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

export function LessonImageEditor({ variant = "lesson", lesson, field, upload, disabled, onFile, onChange }: {
  variant?: StudyWorkspaceVariant;
  lesson: Lesson;
  field: LessonImageField;
  upload?: LessonImageUpload;
  disabled: boolean;
  onFile: (field: LessonImageField, file: File) => void;
  onChange: (patch: LessonMediaPatch) => void;
}) {
  const { t } = useLanguage();
  const [modalOpen, setModalOpen] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  const logo = field === "schoolLogo";
  const media = useLessonMedia(lesson, field);
  const { path, url, crop, cropField, frameAspect } = media;
  const labels = imageLabels[field];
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
    {currentUpload?.stage && <LessonImageProgress variant={variant} stage={currentUpload.stage} />}
    {currentUpload?.error && <p role="alert">{t("lessons.imageAddError")} {currentUpload.error}</p>}
  </>;

  return <div className={`${variant}-image-editor ${logo ? `${variant}-school-logo-controls` : `${variant}-cover-editor`}`}>
    {path ? (
      <div className={`${variant}-cover-preview-card`} {...dropProps}>
        <LessonMediaFrame variant={variant} media={media} alt={t(labels.alt)} editing>
          <div className={`${variant}-cover-actions`}>
            <button type="button" className={`${variant}-button ${variant}-primary`} onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              setModalOpen(true);
            }}>
              {t("lessons.editCover")}
            </button>
          </div>
          {dragOver && (
            <div className={`${variant}-cover-drop-replace`} aria-hidden="true">
              <span>{t("lessons.coverDropActive")}</span>
            </div>
          )}
        </LessonMediaFrame>
      </div>
    ) : (
      <LessonImageDropzone variant={variant} field={field} ref={picker} label={t(labels.alt)} action={t(labels.choose)} disabled={disabled} onFile={handleFile} />
    )}
    {!modalOpen && feedback}

    {path && <LessonImageCropDialog variant={variant} compact={logo} title={t(labels.title)} closeLabel={t(labels.close)}
      open={modalOpen} src={url} alt={t(labels.alt)} frameAspect={frameAspect} crop={crop}
      actions={{ changeLabel: t(labels.change), removeLabel: t(labels.remove), disabled,
        onFile: handleFile, onRemove: handleRemove }} feedback={feedback}
      onApply={crop => onChange({ [cropField]: crop })} onClose={() => setModalOpen(false)} />}
  </div>;
}
