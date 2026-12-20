import type { StudyWorkspaceVariant } from "./workspace";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LessonStep } from "./contract";
import type { LessonLocale } from "./locale";
import { lessonSectionTitle } from "./sections";
import { LessonSectionList } from "./workspace";
import { useLanguage } from "../../shared/preferences/i18n";

type Drag = { id: string; from: number; to: number; slot: number; pointer?: number; x: number; y: number;
  preview?: { width: number; height: number; offsetX: number; offsetY: number } };

export function LessonOutline({ variant, compact, steps, selected, locale, onSelect, onMove, onRemove }: {
  variant: StudyWorkspaceVariant;
  compact: boolean;
  steps: LessonStep[]; selected?: string; locale: LessonLocale;
  onSelect: (id: string) => void; onMove: (from: number, to: number) => void; onRemove: () => void;
}) {
  const { t } = useLanguage();
  const stepAttribute = `data-${variant}-step` as const;
  const cardClassName = `${variant}-outline-item ${variant}-outline-card`;
  const list = useRef<HTMLOListElement>(null);
  const dragging = useRef<Drag | undefined>(undefined);
  const frame = useRef(0);
  const [drag, setDrag] = useState<Drag>();
  const draggedStep = drag && steps[drag.from];
  function cancel() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    dragging.current = undefined;
    setDrag(undefined);
  }
  useEffect(() => {
    window.addEventListener("blur", cancel);
    return () => { cancelAnimationFrame(frame.current); window.removeEventListener("blur", cancel); };
  }, []);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected, compact]);
  useEffect(() => {
    if (compact && dragging.current) cancel();
  }, [compact]);
  function point(y: number, x: number) {
    const current = dragging.current;
    if (!current || !list.current) return false;
    const next = { ...current, x, y };
    dragging.current = next;
    setDrag(next);
    const bounds = list.current.parentElement!.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return false;
    const rows = [...list.current.querySelectorAll<HTMLElement>(`[${stepAttribute}]`)];
    const index = rows.findIndex(row => {
      const rect = row.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    const slot = index < 0 ? rows.length : index;
    const to = Math.min(steps.length - 1, slot > current.from ? slot - 1 : slot);
    if (to !== current.to || slot !== current.slot) {
      dragging.current = { ...next, to, slot };
      setDrag(dragging.current);
    }
    return true;
  }
  function finish() {
    const current = dragging.current;
    cancel();
    if (current) onMove(current.from, current.to);
  }
  function scroll() {
    const current = dragging.current, container = list.current?.parentElement;
    if (!current || !container) return;
    const bounds = container.getBoundingClientRect();
    const amount = current.x < bounds.left || current.x > bounds.right ? 0
      : current.y < bounds.top + 32 ? -8 : current.y > bounds.bottom - 32 ? 8 : 0;
    if (amount) { container.scrollTop += amount; point(current.y, current.x); }
    frame.current = requestAnimationFrame(scroll);
  }
  return <>
    {!compact && <p id={`${variant}-drag-instructions`} className="sr-only">{t("lessons.dragInstructions")}</p>}
    <LessonSectionList steps={steps} selected={selected} locale={locale} onSelect={onSelect} ref={list} onKeyDown={event => {
      if (event.key === "Escape" && dragging.current) { event.preventDefault(); cancel(); }
      else if ((event.key === "Delete" || event.key === "Backspace") && !event.repeat && !event.nativeEvent.isComposing
        && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !dragging.current
        && (event.target as HTMLElement).closest<HTMLElement>(`[${stepAttribute}]`)?.getAttribute(stepAttribute) === selected && selected) {
        event.preventDefault();
        onRemove();
      }
    }} configureRow={(step, i, name, current) => ({
      item: { className: compact ? `${variant}-outline-item` : cardClassName, [stepAttribute]: step.id, "data-selected": current,
        "data-dragging": drag?.id === step.id, "data-drop-before": drag && drag.to !== drag.from && drag.slot === i,
        "data-drop-after": drag && drag.to !== drag.from && drag.slot === steps.length && i === steps.length - 1 },
      button: { title: compact ? name : undefined, "aria-keyshortcuts": current ? "Delete Backspace" : undefined },
      indicator: compact ? <span className={`${variant}-outline-status`} aria-hidden="true" /> : undefined,
      controls: !compact && <button className={`${variant}-drag-handle`} aria-label={t("lessons.dragStep", { name })}
            aria-describedby={`${variant}-drag-instructions`} aria-pressed={drag?.id === step.id}
            onPointerDown={event => {
              if (event.button !== 0 || !event.isPrimary) return;
              event.preventDefault();
              event.currentTarget.focus({ preventScroll: true });
              event.currentTarget.setPointerCapture(event.pointerId);
              const rect = event.currentTarget.parentElement!.getBoundingClientRect();
              const current = { id: step.id, from: i, to: i, slot: i, pointer: event.pointerId, x: event.clientX, y: event.clientY,
                preview: { width: rect.width, height: rect.height, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top } };
              dragging.current = current;
              setDrag(current);
            }}
            onPointerMove={event => {
              if (dragging.current?.pointer === event.pointerId) {
                point(event.clientY, event.clientX);
                if (!frame.current) frame.current = requestAnimationFrame(scroll);
              }
            }}
            onPointerUp={event => {
              if (dragging.current?.pointer !== event.pointerId) return;
              if (point(event.clientY, event.clientX)) finish(); else cancel();
            }} onPointerCancel={cancel} onLostPointerCapture={() => { if (dragging.current?.pointer !== undefined) cancel(); }}
            onBlur={() => { if (dragging.current?.pointer === undefined) cancel(); }}
            onKeyDown={event => {
              if (event.key === " " || event.key === "Enter") {
                event.preventDefault();
                if (dragging.current?.id === step.id) finish();
                else { const current = { id: step.id, from: i, to: i, slot: i, x: 0, y: 0 }; dragging.current = current; setDrag(current); }
              } else if (dragging.current?.id === step.id && ["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const current = dragging.current;
                const to = event.key === "Home" ? 0 : event.key === "End" ? steps.length - 1
                  : Math.max(0, Math.min(steps.length - 1, current.to + (event.key === "ArrowDown" ? 1 : -1)));
                dragging.current = { ...current, to, slot: to > current.from ? to + 1 : to };
                setDrag(dragging.current);
              }
            }}><span aria-hidden="true">⠿</span></button>,
    })} />
    {drag?.preview && draggedStep && createPortal(<div className={`${cardClassName} ${variant}-outline-drag-preview`}
      aria-hidden="true" data-selected={draggedStep.id === selected}
      style={{ left: drag.x - drag.preview.offsetX, top: drag.y - drag.preview.offsetY, width: drag.preview.width, height: drag.preview.height }}>
      <span className={`${variant}-drag-handle`}><span>⠿</span></span>
      <div className={`${variant}-outline-row`}>
        <strong className={`${variant}-outline-label`}>{lessonSectionTitle(draggedStep, locale, t("lessons.untitledSection"))}</strong>
      </div>
    </div>, document.body)}
    <p className="sr-only" role="status">{drag ? t("lessons.dragPosition", { position: drag.to + 1, total: steps.length }) : ""}</p>
  </>;
}
