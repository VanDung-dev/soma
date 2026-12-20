import { useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type { ReactNode, Ref } from "react";
import type { StudyWorkspaceVariant } from "./workspace";
import { createPortal } from "react-dom";
import type { Catalog } from "../../shared/catalog/types";
import { ExplodeControls } from "../../shared/viewer/explode-controls";
import { useCatalog } from "../../shared/catalog/use-catalog";
import { ViewerHoldProgress } from "../../shared/viewer/viewer-status";
import { useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import type { SceneView } from "../../shared/viewer/contracts";
import { lessonSceneStep } from "./contract";
import type { Lesson, LessonScene, ModelTag } from "./contract";
import { useLessonViewer } from "./viewer";
import { LessonModelHud } from "./model-hud";
import { LessonModelCanvas, LessonModelSurface } from "./model-surface";
import { StudyStructureTools } from "./structure-tools";
import { ModelTags } from "./model-tags";
import { ModelTagEditor } from "./model-tag-editor";

export type StudyTagAuthoring = {
  tags: readonly ModelTag[];
  language: Language;
  onChange: (tags: ModelTag[]) => void;
  instanceKey?: string;
  controls?: ReactNode;
};

type SceneProps = {
  variant: StudyWorkspaceVariant;
  modelIds: string[]; scene: LessonScene; sectionId: string; frame: HTMLElement; inactive: boolean;
  settingsControlsHost: HTMLElement | null;
  settingsActionsHost: HTMLElement | null;
  onHideStructures: (ids: string[]) => void;
  sceneRef?: Ref<EditorSceneHandle>;
  revealPart?: { id: string; target?: boolean };
  onSceneChange?: () => void;
  tagAuthoring?: StudyTagAuthoring;
  onReloadModel: () => void;
  reloadVersion: number;
  resetVersion: number;
};

export type EditorSceneHandle = { capture: () => { view: SceneView; visibleIds: string[] } | undefined; resize: () => void };

export function resolveEditorScene(lesson: Lesson, index: number): LessonScene | undefined {
  const step = lesson.steps[index];
  if (step && step.kind !== "text") return step;
  const modelId = lesson.modelIds?.[0] || lesson.modelId;
  return lessonSceneStep(lesson, Math.max(0, index)) ?? lesson.scene ?? (modelId ? { targetId: modelId } : undefined);
}

export function EditorScene(props: SceneProps) {
  const { t } = useLanguage();
  const { variant } = props;
  const { catalog, failed } = useCatalog("Lesson scene catalog failed");

  if (catalog) return <Scene key={props.reloadVersion} catalog={catalog} {...props} />;
  return createPortal(<LessonModelHud className={`${variant}-editor-hud`} variant={variant} showCredit={false}
    status={<p className={`model-status${failed ? " model-error" : ""}`} role={failed ? "alert" : "status"}>
      {t(failed ? "lessons.targetError" : "viewer.status.loading")}
    </p>} />, props.frame);
}

function Scene({ variant, catalog, modelIds, scene, sectionId, frame, inactive, settingsControlsHost, settingsActionsHost,
  onHideStructures, sceneRef, revealPart, onSceneChange, tagAuthoring, onReloadModel, resetVersion }: SceneProps & { catalog: Catalog }) {
  const { language, t } = useLanguage();
  const tags = tagAuthoring?.tags;
  const tagLanguage = tagAuthoring?.language ?? language;
  const labelIds = useMemo(() => tags?.map(tag => tag.structureId), [tags]);
  const viewer = useLessonViewer({ catalog, modelIds, scene, visible: !inactive, sectionId, resetVersion, labelIds,
    authoring: { onHide: onHideStructures, onCameraChange: onSceneChange } });
  const { ids, ready, session, state, hold, snapTarget, resize } = viewer;
  const hudState = useMemo(() => {
    const requested = new Set(modelIds.flatMap(id => catalog.members(id)));
    return { ...state, structureIds: state.structureIds.filter(id => requested.has(id)),
      visibleIds: new Set([...state.visibleIds].filter(id => requested.has(id))) };
  }, [catalog, modelIds, state]);
  const snapPart = useMemo(() => catalog.detail(snapTarget), [catalog, snapTarget, state.structureIds]);
  const separated = !!state.movingId || !!state.separatedIds.size;
  const revealedPart = useRef<{ id: string; target?: boolean }>(undefined);
  useImperativeHandle(sceneRef, () => ({
    capture: () => {
      if (!ready || separated) return;
      const view = session.captureView();
      if (view) return { view, visibleIds: [...state.visibleIds] };
    },
    resize,
  }), [ready, separated, session, state.visibleIds, resize]);
  useEffect(() => {
    if (!ready || inactive || !revealPart || revealedPart.current === revealPart || (!revealPart.target && !ids.includes(revealPart.id))) return;
    const animation = requestAnimationFrame(() => {
      const revealed = revealPart.target ? session.browseTarget(revealPart.id) : session.browseStructure(revealPart.id);
      if (revealed) revealedPart.current = revealPart;
    });
    return () => cancelAnimationFrame(animation);
  }, [ready, inactive, session, ids, revealPart]);

  return <>
    {settingsControlsHost && createPortal(
      <ExplodeControls value={state.explosionAmount} disabled={inactive || !ready || separated} locked={separated} onChange={amount => {
        session.changeExplosion(amount);
        onSceneChange?.();
      }} />, settingsControlsHost)}
    {settingsActionsHost && createPortal(<>
      <button className={`${variant}-button`} disabled={inactive || !ready}
        onClick={() => { if (session.control([{ kind: "reset" }])) onSceneChange?.(); }}>{t("lessons.resetModelScene")}</button>
      <button className={`${variant}-button`} disabled={inactive || !ready || separated}
        onClick={onReloadModel}>{t("lessons.reloadModel")}</button>
    </>, settingsActionsHost)}
    {createPortal(<div className={`${variant}-editor-scene ${variant}-model-surface`} inert={inactive} data-active={!inactive} aria-hidden={inactive} aria-label={t("viewer.section.label")} role="group">
      {createPortal(<LessonModelCanvas viewer={viewer} inactive={inactive} />, frame.closest(`.${variant}-editor`)!)}
      <LessonModelSurface viewer={viewer}
        overlay={!inactive && !state.error && !!tags?.length && <ModelTags key={tagAuthoring?.instanceKey ?? sectionId}
          tags={tags} catalog={catalog} language={tagLanguage} viewer={viewer}
          onPlace={tagAuthoring && ((id, position) =>
            tagAuthoring.onChange(tagAuthoring.tags.map(tag => tag.structureId === id ? { ...tag, position } : tag)))} />}
        hud={{ className: `${variant}-editor-hud`, variant, state: hudState, totalSystems: modelIds.length,
        beforeStatus: <>
          {snapPart && <p className="model-status model-snap-hint" role="status">{t("viewer.snapHint", { name: snapPart.names[language] })}</p>}
          {separated && <p className="model-status separation-status" role="status">{t("context.dragHint")}</p>}
        </>,
        actions: tagAuthoring?.controls,
      }}>
        {ready && <StudyStructureTools key={sectionId} variant={variant} catalog={catalog} session={session} state={state} ids={ids}
          partDetails={tagAuthoring && (id => <ModelTagEditor tags={tagAuthoring.tags} structureId={id}
            language={tagLanguage} buttonClassName={`${variant}-button`} onChange={tagAuthoring.onChange} />)} />}
        {hold && <ViewerHoldProgress key={hold.action} hold={hold} />}
      </LessonModelSurface>
    </div>, frame)}
  </>;
}
