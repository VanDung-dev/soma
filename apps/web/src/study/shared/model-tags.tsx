import { useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import type { Catalog } from "../../shared/catalog/types";
import { translateMessage, useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import { lessonTextLanguage } from "./locale";
import type { useLessonViewer } from "./viewer";
import { emptyLessonText } from "./contract";
import type { LessonStep, ModelTag, ModelTagPosition } from "./contract";
import "./model-tags.css";

type DisplayedModelTag = {
  structureId: string;
  name: string;
  nameLanguage: Language;
  text: string;
  noteLanguage: Language;
  position?: ModelTagPosition;
};

export function sectionModelTags(step: Pick<LessonStep, "modelTags" | "labelIds">): readonly ModelTag[] {
  return step.modelTags ?? step.labelIds?.map(structureId => ({ structureId, text: emptyLessonText })) ?? [];
}

export function modelTagName(catalog: Catalog, structureId: string, language: Language) {
  const names = catalog.detail(structureId)?.names;
  if (!names) return;
  const nameLanguage = lessonTextLanguage(names, language, true);
  const name = names[nameLanguage].trim();
  if (name) return { name, nameLanguage };
}

type TagPlacement = (structureId: string, position: ModelTagPosition) => void;
type LessonViewer = ReturnType<typeof useLessonViewer>;
const inset = 3;

function positionWithinFrame(frame: HTMLDivElement, card: DOMRect, dx: number, dy: number): ModelTagPosition {
  const bounds = frame.getBoundingClientRect();
  const margin = bounds.width / (frame.clientWidth || 1) * inset;
  const width = bounds.width - card.width - margin * 2;
  const height = bounds.height - card.height - margin * 2;
  return {
    x: width > 0 ? Math.max(0, Math.min(1, (card.left - bounds.left + dx - margin) / width)) : 0.5,
    y: height > 0 ? Math.max(0, Math.min(1, (card.top - bounds.top + dy - margin) / height)) : 0.5,
  };
}

export function ModelTags({ tags, catalog, language, fallback = false, viewer, onPlace }: {
  tags: readonly ModelTag[];
  catalog: Catalog;
  language: Language;
  fallback?: boolean;
  viewer: LessonViewer;
  onPlace?: TagPlacement;
}) {
  const { t } = useLanguage();
  const frame = useRef<HTMLDivElement>(null);
  const instructionsId = useId();
  const structureIds = viewer.state.structureIds;
  const displayed = useMemo(() => tags.map(({ structureId, text, position }, index): DisplayedModelTag => {
    const title = modelTagName(catalog, structureId, language);
    const noteLanguage = lessonTextLanguage(text, language, fallback);
    return {
      structureId, text: text[noteLanguage].trim(), noteLanguage, position,
      name: title?.name ?? translateMessage("study.unavailableTagStructure", language, { number: index + 1 }),
      nameLanguage: title?.nameLanguage ?? language,
    };
  }), [tags, catalog, language, fallback, structureIds]);
  return <div className="model-tags" role="group" aria-label={t("study.modelTags")} ref={frame}
    style={{ "--model-tag-inset": `${inset}px` } as CSSProperties}>
    {onPlace && <span className="sr-only" id={instructionsId}>{t("study.moveModelTag")}</span>}
    {displayed.map((tag, index) => <ModelTagCallout key={tag.structureId} tag={tag} count={displayed.length} index={index}
      frame={frame} viewer={viewer} onPlace={onPlace} instructionsId={instructionsId} />)}
  </div>;
}

function ModelTagCallout({ tag, count, index, frame, viewer, onPlace, instructionsId }: {
  tag: DisplayedModelTag;
  count: number;
  index: number;
  frame: RefObject<HTMLDivElement | null>;
  viewer: LessonViewer;
  onPlace?: TagPlacement;
  instructionsId: string;
}) {
  const end = index % 2 === 1;
  const laneCount = end ? Math.floor(count / 2) : Math.ceil(count / 2);
  const slot = (Math.floor(index / 2) + 0.5) / laneCount;
  const [moving, setMoving] = useState<ModelTagPosition>();
  const drag = useRef<{ pointer: number; x: number; y: number; card: DOMRect; moved: boolean }>(null);
  const suppressClick = useRef(false);
  const position = moving ?? tag.position;
  const { structureId } = tag;
  const selected = viewer.state.selected === structureId;

  function moveTag(event: PointerEvent<HTMLButtonElement>, dropping: boolean) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start.moved ||= Math.hypot(dx, dy) >= 4;
    const next = start.moved && frame.current ? positionWithinFrame(frame.current, start.card, dx, dy) : undefined;
    if (dropping) {
      drag.current = null;
      suppressClick.current = start.moved;
      setMoving(undefined);
      if (next) onPlace?.(structureId, next);
    } else if (next) setMoving(next);
  }

  function cancelDrag() {
    if (!drag.current) return;
    suppressClick.current = drag.current.moved;
    drag.current = null;
    setMoving(undefined);
  }

  return <div className="model-tag-anchor" hidden
    data-end={end} data-selected={selected} data-moving={!!moving} data-placed={!!position}
    style={{
      "--tag-count": laneCount, "--tag-slot": slot,
      "--tag-x": position?.x, "--tag-y": position?.y,
    } as CSSProperties}
    ref={node => {
      if (node) viewer.labelNodes.current.set(structureId, node);
      else viewer.labelNodes.current.delete(structureId);
    }}>
    <button type="button" className="model-tag" data-editable={!!onPlace}
      aria-pressed={selected} aria-describedby={onPlace ? instructionsId : undefined}
      onPointerDown={event => {
        if (!onPlace || !event.isPrimary || event.button !== 0) return;
        const button = event.currentTarget;
        suppressClick.current = false;
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, card: button.getBoundingClientRect(), moved: false };
        button.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => moveTag(event, false)}
      onPointerUp={event => moveTag(event, true)}
      onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
      onKeyDown={event => {
        if (!onPlace || !frame.current) return;
        if (event.key === "Escape" && drag.current) {
          cancelDrag();
          event.stopPropagation();
          return;
        }
        const dx = event.key === "ArrowLeft" ? -12 : event.key === "ArrowRight" ? 12 : 0;
        const dy = event.key === "ArrowUp" ? -12 : event.key === "ArrowDown" ? 12 : 0;
        if (!dx && !dy) return;
        event.preventDefault();
        event.stopPropagation();
        onPlace(structureId, positionWithinFrame(frame.current, event.currentTarget.getBoundingClientRect(), dx, dy));
      }}
      onClick={event => {
        const ignore = suppressClick.current && event.detail > 0;
        suppressClick.current = false;
        if (!ignore) viewer.session.browseStructure(structureId);
      }}>
      <span lang={tag.nameLanguage}>{tag.name}</span>
      {tag.text && <span className="model-tag-note" lang={tag.noteLanguage}>{tag.text}</span>}
    </button>
  </div>;
}
