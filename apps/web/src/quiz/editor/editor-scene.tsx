import { useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type { Ref } from "react";
import { createPortal } from "react-dom";
import type { Catalog } from "../../catalog/types";
import { ExplodeControls } from "../../viewer/explode-controls";
import { useCatalog } from "../../catalog/use-catalog";
import { ViewerHoldProgress } from "../../viewer/viewer-status";
import { translateMessage, useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import type { SceneView } from "../../viewer/contracts";
import { lessonSceneStep } from "../shared/contract";
import type { Lesson, LessonQuestion, LessonScene, ModelTag } from "../shared/contract";
import { useLessonViewer } from "../../study/viewer";
import { LessonModelHud } from "../../study/model-hud";
import { LessonModelCanvas, LessonModelSurface } from "../../study/model-surface";
import { LessonStructureTools } from "./structure-tools";
import { displayModelTags, ModelTags } from "../../study/model-tags";
import { ModelTagEditor } from "../../study/model-tag-editor";
import { LessonAnswerControl } from "../shared/answer-control";

type SceneProps = {
  modelIds: string[]; scene: LessonScene; sectionId: string; frame: HTMLElement; inactive: boolean;
  settingsControlsHost: HTMLElement | null;
  settingsActionsHost: HTMLElement | null;
  onHideStructures: (ids: string[]) => void;
  sceneRef?: Ref<EditorSceneHandle>;
  revealPart?: { id: string; target?: boolean };
  onSceneChange?: () => void;
  tagAuthoring?: {
    questions: readonly LessonQuestion[];
    question?: LessonQuestion;
    tags: readonly ModelTag[];
    language: Language;
    onSelect: (id?: string) => void;
    onChange: (tags: ModelTag[]) => void;
    onQuestionChange: (question: LessonQuestion) => void;
  };
  onReloadModel: () => void;
  reloadVersion: number;
  resetVersion: number;
};

export type EditorSceneHandle = {
  capture: () => { view: SceneView; visibleIds: string[] } | undefined;
  resize: () => void;
};

export function resolveEditorScene(lesson: Lesson, index: number): LessonScene | undefined {
  const step = lesson.steps[index];
  if (step && step.kind !== "text") return step;
  const modelId = lesson.modelIds?.[0] || lesson.modelId;
  return lessonSceneStep(lesson, Math.max(0, index)) ?? lesson.scene ?? (modelId ? { targetId: modelId } : undefined);
}

export function EditorScene(props: SceneProps) {
  const { t } = useLanguage();
  const { catalog, failed } = useCatalog("Lesson scene catalog failed");

  if (catalog) return <Scene key={props.reloadVersion} catalog={catalog} {...props} />;
  return createPortal(<LessonModelHud className="quiz-editor-hud" variant="quiz" showCredit={false}
    status={<p className={`model-status${failed ? " model-error" : ""}`} role={failed ? "alert" : "status"}>
      {t(failed ? "lessons.targetError" : "viewer.status.loading")}
    </p>} />, props.frame);
}

function Scene({ catalog, modelIds, scene, sectionId, frame, inactive, settingsControlsHost, settingsActionsHost,
  onHideStructures, sceneRef, revealPart, onSceneChange, tagAuthoring, onReloadModel, resetVersion }: SceneProps & { catalog: Catalog }) {
  const { language, t } = useLanguage();
  const tagNotes = tagAuthoring?.tags;
  const tagQuestion = tagAuthoring?.question;
  const tagLanguage = tagAuthoring?.language ?? language;
  const tags = useMemo(() => displayModelTags(tagNotes, catalog, tagLanguage, false), [tagNotes, catalog, tagLanguage]);
  const labelIds = useMemo(() => tags.map(tag => tag.structureId), [tags]);
  const viewer = useLessonViewer({ catalog, modelIds, scene, visible: !inactive, sectionId, resetVersion,
    labelIds, authoring: { onHide: onHideStructures, onCameraChange: onSceneChange } });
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
      <button className="quiz-button" disabled={inactive || !ready}
        onClick={() => { if (session.control([{ kind: "reset" }])) onSceneChange?.(); }}>{t("lessons.resetModelScene")}</button>
      <button className="quiz-button" disabled={inactive || !ready || separated}
        onClick={onReloadModel}>{t("lessons.reloadModel")}</button>
    </>, settingsActionsHost)}
    {createPortal(<div className="quiz-editor-scene quiz-model-surface" inert={inactive} data-active={!inactive} aria-hidden={inactive} aria-label={t("viewer.section.label")} role="group">
      {createPortal(<LessonModelCanvas viewer={viewer} inactive={inactive} />, frame.closest(".quiz-editor")!)}
      <LessonModelSurface viewer={viewer}
        overlay={!inactive && !state.error && tags.length > 0 && <ModelTags key={`${sectionId}/${tagQuestion?.id ?? ""}`}
          tags={tags} viewer={viewer} onPlace={tagAuthoring && ((id, position) =>
            tagAuthoring.onChange(tagAuthoring.tags.map(tag => tag.structureId === id ? { ...tag, position } : tag)))} />}
        hud={{ className: "quiz-editor-hud", variant: "quiz", state: hudState, totalSystems: modelIds.length,
        beforeStatus: <>
          {snapPart && <p className="model-status model-snap-hint" role="status">{t("viewer.snapHint", { name: snapPart.names[language] })}</p>}
          {separated && <p className="model-status separation-status" role="status">{t("context.dragHint")}</p>}
        </>,
        actions: tagAuthoring && tagAuthoring.questions.length > 0 && <div className="quiz-model-tag-controls">
          <label>{translateMessage("quiz.tagQuestion", tagLanguage)}
            <select value={tagQuestion?.id ?? ""} onChange={event => tagAuthoring.onSelect(event.currentTarget.value || undefined)}>
              <option value="">{translateMessage("quiz.tagSection", tagLanguage)}</option>
              {tagAuthoring.questions.map((question, index) => <option value={question.id} key={question.id}>
                {translateMessage("lessons.questionNumber", tagLanguage, { number: index + 1 })}
              </option>)}
            </select>
          </label>
          {!!tagNotes?.length && tagQuestion && <label>
            <LessonAnswerControl multiple checked={!!tagQuestion.notesAfterCheck}
              onChange={event => tagAuthoring.onQuestionChange({ ...tagQuestion,
                notesAfterCheck: event.currentTarget.checked || undefined })} />
            {translateMessage("quiz.notesAfterCheck", tagLanguage)}
          </label>}
        </div>,
      }}>
        {ready && <LessonStructureTools key={sectionId} catalog={catalog} session={session} state={state} ids={ids}
          partDetails={tagAuthoring && (id => <ModelTagEditor tags={tagAuthoring.tags} structureId={id}
            language={tagLanguage} buttonClassName="quiz-button" onChange={tagAuthoring.onChange} />)} />}
        {hold && <ViewerHoldProgress key={hold.action} hold={hold} />}
      </LessonModelSurface>
    </div>, frame)}
  </>;
}
