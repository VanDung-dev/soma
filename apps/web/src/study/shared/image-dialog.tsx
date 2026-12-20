import type { StudyWorkspaceVariant } from "./workspace";
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { LineIcon } from "../../shared/ui/icons";
import { LessonImageInput } from "./image-dropzone";

export function LessonImageDialog({ variant = "lesson", title, closeLabel, open, compact, onClose, children }: {
  variant?: StudyWorkspaceVariant;
  title: string;
  closeLabel: string;
  open: boolean;
  compact?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open === open) return;
    if (open) dialog.showModal();
    else dialog.close();
  }, [open]);

  return <dialog ref={ref} className={`${variant}-cover-modal${compact ? ` ${variant}-cover-modal--logo` : ""}`} aria-labelledby={titleId}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className={`${variant}-cover-modal-header`}>
      <h2 id={titleId}>{title}</h2>
      <button type="button" className="controls-info" aria-label={closeLabel} onClick={onClose}>
        <LineIcon name="close-small" size={14} />
      </button>
    </header>
    {children}
  </dialog>;
}

export function LessonImageDialogActions({ variant = "lesson", changeLabel, removeLabel, disabled, onFile, onRemove }: {
  variant?: StudyWorkspaceVariant;
  changeLabel: string;
  removeLabel: string;
  disabled: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div className={`${variant}-cover-modal-image-actions`}>
    <LessonImageInput ref={input} label={changeLabel} disabled={disabled} onFile={onFile} />
    <button type="button" className={`${variant}-button`} disabled={disabled} onClick={() => input.current?.click()}>{changeLabel}</button>
    <button type="button" className={`${variant}-button`} disabled={disabled} onClick={onRemove}>{removeLabel}</button>
  </div>;
}
