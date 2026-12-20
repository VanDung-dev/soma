import type { StudyWorkspaceVariant } from "./workspace";
import { useRef, useState } from "react";
import type { DragEvent, Ref } from "react";
import { useLanguage } from "../../shared/preferences/i18n";
import { lessonMediaFields } from "./image-crop";
import type { LessonImageField } from "./image-crop";

export function useLessonImageDrop(onFile: (file: File) => void, disabled: boolean) {
  const [dragging, setDragging] = useState(false);

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = disabled ? "none" : "copy";
    if (!disabled) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    const destination = event.relatedTarget;
    if (!(destination instanceof Node) || !event.currentTarget.contains(destination)) setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !disabled) onFile(file);
  }

  return { dragging: dragging && !disabled, dropProps: { onDragOver, onDragLeave, onDrop } };
}

export function LessonImageInput({ label, disabled, onFile, ref }: {
  label: string;
  disabled: boolean;
  onFile: (file: File) => void;
  ref: Ref<HTMLInputElement>;
}) {
  return <input ref={ref} type="file" aria-label={label} accept="image/png,image/jpeg,image/webp" hidden disabled={disabled}
    onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file && !disabled) onFile(file);
    }} />;
}

export function LessonImageDropzone({ variant = "lesson", label, action, field, disabled, onFile, ref }: {
  variant?: StudyWorkspaceVariant;
  label: string;
  action: string;
  field: LessonImageField;
  disabled: boolean;
  onFile: (file: File) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const { dragging, dropProps } = useLessonImageDrop(onFile, disabled);

  return <>
    <LessonImageInput ref={input} label={label} disabled={disabled} onFile={onFile} />
    <button ref={ref} type="button" className={`${variant}-cover-dropzone${field === "schoolLogo" ? ` ${variant}-cover-dropzone--logo` : ""}`}
      {...dropProps} style={{ aspectRatio: lessonMediaFields[field].frameAspect }} data-dragging={dragging || undefined} disabled={disabled}
      aria-label={action} onClick={() => input.current?.click()}>
      <span className={`${variant}-cover-dropzone-inner`}>
        <strong>{dragging ? t("lessons.coverDropActive") : action}</strong>
        {!dragging && <span>{t("lessons.imageDropHint")}</span>}
      </span>
    </button>
  </>;
}
