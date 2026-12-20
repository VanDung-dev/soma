import type { StudyWorkspaceVariant } from "./workspace";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentProps, PointerEvent, ReactNode } from "react";
import { useLanguage } from "../../shared/preferences/i18n";
import type { LessonImageCrop } from "./contract";
import { clampImageCrop, defaultImageCrop, LessonCroppedImage } from "./image-crop";
import { LessonImageDialog, LessonImageDialogActions } from "./image-dialog";

type CropEditorProps = {
  variant?: StudyWorkspaceVariant;
  src?: string;
  alt: string;
  frameAspect: number;
  crop?: LessonImageCrop;
  actions: Omit<ComponentProps<typeof LessonImageDialogActions>, "variant">;
  feedback?: ReactNode;
  onApply: (crop: LessonImageCrop) => void;
  onClose: () => void;
};

export function LessonImageCropDialog({ variant = "lesson", open, title, closeLabel, compact, ...props }: CropEditorProps & {
  open: boolean;
  title: string;
  closeLabel: string;
  compact?: boolean;
}) {
  return <LessonImageDialog variant={variant} open={open} title={title} closeLabel={closeLabel} compact={compact} onClose={props.onClose}>
    {open && <ImageCropEditor variant={variant} key={props.src} {...props} />}
  </LessonImageDialog>;
}

function ImageCropEditor({ variant = "lesson", src, alt, frameAspect, crop: savedCrop, actions, feedback, onApply, onClose }: CropEditorProps) {
  const { t } = useLanguage();
  const crop = savedCrop ?? defaultImageCrop;
  const [current, setCurrent] = useState(crop);
  const [aspect, setAspect] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; crop: LessonImageCrop; width: number; height: number } | null>(null);
  useEffect(() => { setCurrent(crop); }, [crop]);

  const zoomCrop = useCallback((current: LessonImageCrop, value: number) => {
    const zoom = Math.min(3, Math.max(1, Math.round(value * 100) / 100));
    return clampImageCrop({ ...current, zoom }, aspect, frameAspect);
  }, [aspect, frameAspect]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      setCurrent(current => zoomCrop(current, current.zoom - event.deltaY * 0.002));
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoomCrop]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const { width, height } = event.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    drag.current = { x: event.clientX, y: event.clientY, crop: current, width, height };
    setDragging(true);
  }

  function moveImage(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) return;
    const x = Math.round((start.crop.x + (event.clientX - start.x) / start.width * 100) * 10) / 10;
    const y = Math.round((start.crop.y + (event.clientY - start.y) / start.height * 100) * 10) / 10;
    setCurrent(current => clampImageCrop({ ...current, x, y }, aspect, frameAspect));
  }

  function stopDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
    drag.current = null;
    setDragging(false);
  }

  return <>
    {src && <div className={`${variant}-cover-modal-body`}>
      <div className={`${variant}-cover-modal-frame`} ref={frame} style={{ aspectRatio: frameAspect }} data-dragging={dragging}
        tabIndex={0} role="region" aria-label={t("lessons.cropHelp")}
        onPointerDown={startDrag} onPointerMove={moveImage} onPointerUp={stopDrag} onPointerCancel={stopDrag}>
        <LessonCroppedImage variant={variant} src={src} alt={alt} crop={current} frameAspect={frameAspect} onAspectChange={setAspect} />
        <div className={`${variant}-cover-grid`} aria-hidden="true" />
        <span className={`${variant}-cover-hint`} aria-hidden="true">
          <span className={`${variant}-cover-hint-icon`}>✥</span>
          {t("lessons.cropHelp")}
        </span>
      </div>
      <div className={`${variant}-cover-modal-zoom`}>
        <button type="button" className={`${variant}-button ${variant}-cover-tool`} disabled={current.zoom <= 1}
          aria-label={t("lessons.zoomOut")} title={t("lessons.zoomOut")}
          onClick={() => setCurrent(current => zoomCrop(current, current.zoom - 0.1))}>–</button>
        <input type="range" min="1" max="3" step="0.02" value={current.zoom} aria-label={t("lessons.zoomCover")}
          onChange={event => {
            const zoom = Number(event.target.value);
            setCurrent(current => zoomCrop(current, zoom));
          }} />
        <button type="button" className={`${variant}-button ${variant}-cover-tool`} disabled={current.zoom >= 3}
          aria-label={t("lessons.zoomIn")} title={t("lessons.zoomIn")}
          onClick={() => setCurrent(current => zoomCrop(current, current.zoom + 0.1))}>+</button>
        <span className={`${variant}-cover-zoom-val`}>{Math.round(current.zoom * 100)}%</span>
      </div>
    </div>}
    <LessonImageDialogActions variant={variant} {...actions} />
    {feedback}
    <footer className={`${variant}-cover-modal-footer`}>
      <button type="button" className={`${variant}-button`} disabled={!src || (current.zoom === 1 && current.x === 0 && current.y === 0)}
        onClick={() => setCurrent(defaultImageCrop)}>{t("lessons.resetCoverFraming")}</button>
      <div className={`${variant}-cover-modal-actions`}>
        <button type="button" className={`${variant}-button`} onClick={onClose}>{t("lessons.cancel")}</button>
        <button type="button" className={`${variant}-button ${variant}-primary`} disabled={!src || actions.disabled} onClick={() => {
          onApply(current);
          onClose();
        }}>{t("lessons.apply")}</button>
      </div>
    </footer>
  </>;
}
