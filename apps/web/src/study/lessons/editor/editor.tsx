import type { ReactNode, Ref } from "react";
import { useLessonImages } from "../../shared/media/image-context";
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Catalog } from "../../../shared/catalog/types";
import { translateMessage, useLanguage } from "../../../shared/i18n";
import type { Language } from "../../../shared/i18n";
import { emptyLessonText, LessonValidationError, lessonSceneFields, lessonSceneStep, lessonSnapshotFields, lessonText, newLessonId, readLesson, lessonDisplayLocale } from "../../shared/contract";
import type { Lesson, LessonScene, LessonStep, ModelTag } from "../../shared/contract";
import { sectionModelTags } from "../../shared/viewer/model-tags";
import { EditorScene, resolveEditorScene } from "../../shared/viewer/editor-scene";
import type { EditorSceneHandle } from "../../shared/viewer/editor-scene";
import { LessonModelSetup } from "../../shared/viewer/model-setup";
import { LessonDetails } from "../../shared/workspace/details-editor";
import { useLessonCoverUpload } from "../../shared/media/cover-upload";
import { exportLesson } from "../../shared/storage/source";
import { findLessonSection, lessonSectionAt, lessonSectionTitle, restoreSavedScene } from "../../shared/sections";
import { useLessonSceneVisibleIds } from "../../shared/viewer/viewer";
import { LessonOutline } from "../../shared/workspace/outline-editor";
import { LessonContentPanel, LessonOutlineDetails, LessonStepNavigation, StudyEditorHeader, StudyWorkspaceLayout, useStudyOutline } from "../../shared/workspace/workspace";
import type { StudyEditorExitHandle } from "../../shared/workspace/exit";
import type { LessonImages } from "../../shared/storage/images";
import { useLessonConfirm, useLessonExportConfirm } from "../../shared/workspace/confirm";
import { useModelSettings } from "./model-settings";
import { LessonSectionEditor, useQuestionTagAuthoring } from "./section-editor";

type StudyEditorProps = {
  catalog: Catalog;
  lesson: Lesson;
  saved: Lesson;
  selected?: string;
  outlineInitiallyOpen: boolean;
  saving: boolean;
  saveFailed?: "save" | "conflict";
  autosave: boolean;
  cloud?: ReactNode;
  locale?: Language;
  onLocaleChange: (language: Language) => void;
  onSelect: (id?: string) => void;
  onChange: (lesson: Lesson, images: LessonImages) => Promise<boolean>;
  onDraftChange: (lesson: Lesson) => void;
  onStopEditing: () => void;
  onBack: () => void;
  exitRef?: Ref<StudyEditorExitHandle>;
};

export function StudyEditor({
  catalog, lesson, saved, selected, outlineInitiallyOpen, saving, saveFailed, autosave, cloud, locale, onLocaleChange, onSelect, onChange,
  onDraftChange, onStopEditing, onBack, exitRef,
}: StudyEditorProps) {
  const { language, t } = useLanguage();
  const { images } = useLessonImages();
  const confirm = useLessonConfirm();
  const confirmExport = useLessonExportConfirm();
  const draft = lesson;
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const draftDirty = JSON.stringify({ ...draft, version: saved.version }) !== JSON.stringify(saved);
  const [sceneDirty, setSceneDirty] = useState(false);
  const [exporting, setExporting] = useState(false);
  const savingBlocks = saving && !autosave;
  const { imageUpload, imageUploading: coverUploading, uploadLessonImage } = useLessonCoverUpload(savingBlocks, updateDraft);
  const [contentImageUploading, setContentImageUploading] = useState(false);
  const imageUploading = coverUploading || contentImageUploading;
  const [orderStatus, setOrderStatus] = useState("");
  const index = findLessonSection(draft.steps, selected);
  const outline = useStudyOutline("edit", outlineInitiallyOpen);
  const [sceneFrame, setSceneFrame] = useState<HTMLDivElement | null>(null);
  const [modelControlsHost, setModelControlsHost] = useState<HTMLDivElement | null>(null);
  const [modelActionsHost, setModelActionsHost] = useState<HTMLDivElement | null>(null);
  const modelSettingsTrigger = useRef<HTMLButtonElement>(null);
  const editorLanguage = locale ?? language;
  const outlineLocale = lessonDisplayLocale(language);
  const writingText: typeof t = (key, values) => translateMessage(key, editorLanguage, values);
  useEffect(() => {
    const onlyLanguage = draft.languages?.length === 1 ? draft.languages[0] : undefined;
    if (onlyLanguage && editorLanguage !== onlyLanguage) {
      onLocaleChange(onlyLanguage);
    }
  }, [draft.languages, editorLanguage, onLocaleChange]);
  const { step: active, previous: previousStep, next: nextStep, position } = lessonSectionAt(draft.steps, index);
  const primaryModelId = draft.modelIds?.[0] || draft.modelId;
  const scene = useMemo(() => resolveEditorScene(draft, index), [draft, index]);
  const modelIds = catalog.lessons.sceneModels(draft, scene);
  const primarySceneModelId = modelIds[0] ?? primaryModelId;
  const visibleIds = useLessonSceneVisibleIds(catalog, scene);
  const modelKey = modelIds.join(",");
  const targets = useMemo(() => catalog.lessons.targets(modelKey.split(",")), [catalog, modelKey]);
  const isDirty = draftDirty || sceneDirty;
  const heading = useRef<HTMLHeadingElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const focusAdded = useRef<string | null>(null);
  const sceneHandle = useRef<EditorSceneHandle>(null);
  const editRevision = useRef(0);
  const editedAt = useRef(0);
  const settings = useModelSettings({ catalog, selected, captureScene, onEdit: markEdited });
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    if (focusAdded.current && focusAdded.current === selected) {
      focusAdded.current = null;
      titleField.current?.focus();
    }
  }, [selected]);

  useImperativeHandle(exitRef, () => ({
    hasUnstagedChanges: () => sceneDirty || settings.hasUnapplied(),
    isUploading: () => imageUploading,
    save: async () => {
      if (settings.hasUnapplied()) {
        setError(t("lessons.applyModelSettingsBeforeExit"));
        return false;
      }
      return save(false);
    },
  }));

  const saveAutomatically = useEffectEvent(async () => {
    if (saving || imageUploading || settings.open || performance.now() - editedAt.current < (saveFailed ? 10000 : 1000)) return;
    const sceneReady = !sceneDirty || !showModel || !!sceneHandle.current?.capture();
    const captured = sceneReady ? captureSceneDraft() : undefined;
    if (!captured && !draftDirty) return;
    editedAt.current = performance.now();
    if (await store(captured ?? draft) && captured) setSceneDirty(false);
  });
  useEffect(() => {
    if (!autosave || !isDirty) return;
    const timer = setInterval(() => void saveAutomatically(), 250);
    return () => clearInterval(timer);
  }, [autosave, isDirty]);

  function markEdited() {
    editRevision.current++;
    editedAt.current = performance.now();
  }

  function captureScene() {
    const snapshot = sceneHandle.current?.capture();
    if (!snapshot) setError(t("lessons.sceneSaveUnavailable"));
    return snapshot;
  }

  function stage(next: Lesson) {
    markEdited();
    setError("");
    setSaveNotice("");
    const edited = { ...next, preloadModelIds: undefined };
    onDraftChange(edited);
    return edited;
  }

  function resetScene() {
    if (!active) return;
    const restored = restoreSavedScene(active, savedBaseline, savedModelIds);
    if (restored.kind === "text") return;
    setError("");
    settings.replace(restored, savedModelIds, restored.sceneRef);
  }

  function updateDraft(patch: Partial<Lesson>) {
    return stage({ ...draft, ...patch });
  }

  function captureSceneDraft(captureUnchanged = false): Lesson | undefined {
    if ((!sceneDirty && !captureUnchanged) || !showModel) return draft;
    const snapshot = captureScene();
    if (!snapshot) return;
    const patch = lessonSceneFields({ targetId: sceneTargetId, ...snapshot }, modelIds);
    if (!active) return { ...draft, scene: patch, sceneRef: undefined };
    return { ...draft, steps: draft.steps.map(step => step.id === active.id
      ? { ...step, kind: "observe", ...patch }
      : step) };
  }

  function captureModelView() {
    const view = captureScene()?.view;
    if (!view) return;
    setError("");
    setSceneDirty(false);
    settings.resetView();
    return view;
  }

  function stageSceneDraft() {
    let next = captureSceneDraft();
    if (next && sceneDirty) {
      if (next !== draft) next = stage(next);
      setSceneDirty(false);
    }
    return next;
  }

  function updateActive(value: LessonStep) {
    let nextValue = value;
    const fields = sceneDirty && active ? lessonSnapshotFields(active, value) : undefined;
    if (fields) {
      const captured = captureSceneDraft();
      if (!captured) return;
      const capturedStep = captured.steps.find(step => step.id === value.id);
      if (capturedStep) {
        const capturedScene = capturedStep as LessonStep & Partial<LessonScene>;
        nextValue = {
          ...value,
          ...Object.fromEntries(fields.map(field => [field, capturedScene[field]])),
        } as LessonStep;
      }
      setSceneDirty(false);
    }
    const next = { ...draft, steps: draft.steps.map(step => step.id === value.id ? nextValue : step) };
    return stage(next);
  }

  function updateModelTags(modelTags: ModelTag[]) {
    if (active) updateActive({ ...active, modelTags });
  }

  function hideSceneStructures(ids: string[]) {
    const live = sceneDirty ? captureScene() : undefined;
    if (sceneDirty && !live) return;
    const [, , nextVisibleIds] = catalog.lessons.editVisibility(modelIds, sceneTargetId, visibleIds, { kind: "hide", ids });
    const patch = lessonSceneFields({ targetId: sceneTargetId, visibleIds: nextVisibleIds, view: live?.view ?? scene?.view }, modelIds);
    setSceneDirty(false);
    if (!active) return updateDraft({ scene: patch });
    return updateActive({ ...active, kind: "observe", ...patch });
  }

  async function applyModelSettings() {
    if (!active || !settings.scene) return;
    const nextModelIds = settings.scene.modelIds;
    const currentModelIds = scene?.modelIds ?? modelIds;
    const removedRoots = currentModelIds.filter(id => !nextModelIds.includes(id));
    if (removedRoots.length && (scene?.targetId || scene?.view || scene?.visibleIds?.length)
      && !await confirm(t("lessons.confirmSceneReset"), t("lessons.continue"))) return;
    const patch = settings.capture();
    if (!patch) return;
    setSceneDirty(false);
    updateActive({ ...active, kind: "observe", showModel: undefined, ...patch });
    closeModelSettings();
  }

  function openModelSettings() {
    const live = sceneDirty ? sceneHandle.current?.capture() : undefined;
    if (!stageSceneDraft()) return;
    settings.begin({ modelIds: [...modelIds], targetId: sceneTargetId,
      visibleIds: [...(live?.visibleIds ?? visibleIds)], view: live?.view ?? scene?.view, sceneRef: active?.sceneRef });
  }

  function closeModelSettings() {
    settings.close();
    requestAnimationFrame(() => (modelSettingsTrigger.current ?? heading.current)?.focus({ preventScroll: true }));
  }

  function select(id?: string) {
    if (!stageSceneDraft()) return;
    setError("");
    setSaveNotice("");
    settings.setRevealPart(undefined);
    onSelect(id);
  }

  function copyPreviousScene() {
    if (!active || index < 1) return;
    const source = previousScene;
    if (!source) return;
    const copiedModels = catalog.lessons.sceneModels(draft, source);
    if (!copiedModels.length) return;
    setError("");
    settings.replace(source, copiedModels);
  }

  async function save(captureUnchanged: boolean) {
    if (saving || imageUploading) return false;
    const capturedDraft = captureSceneDraft(captureUnchanged);
    if (!capturedDraft || !await store(capturedDraft)) return false;
    setSceneDirty(false);
    setSaveNotice(t("lessons.lessonSaved"));
    return true;
  }

  async function store(captured: Lesson) {
    const revision = editRevision.current;
    const nextDraft = captured === draft ? draft : { ...captured, preloadModelIds: undefined };
    return await onChange(nextDraft, new Map(images)) && editRevision.current === revision;
  }

  function add() {
    const current = stageSceneDraft();
    if (!current) return;
    const step: LessonStep = { id: newLessonId(), title: emptyLessonText, instruction: emptyLessonText,
      kind: "observe", mode: "content", modelIds: [], targetId: "" };
    const nextDraft = { ...current, steps: [...current.steps, step] };
    stage(nextDraft);
    setSceneDirty(false);
    settings.setRevealPart(undefined);
    focusAdded.current = step.id;
    onSelect(step.id);
  }

  function move(from: number, to: number) {
    const current = stageSceneDraft();
    if (!current || from < 0 || from >= current.steps.length || to < 0 || to >= current.steps.length || from === to) return;
    const steps = [...current.steps];
    const step = steps.splice(from, 1)[0]!;
    steps.splice(to, 0, step);
    const nextDraft = { ...current, steps };
    stage(nextDraft);
    setOrderStatus(t("lessons.stepMoved", { name: lessonSectionTitle(step, outlineLocale, t("lessons.untitledSection")), position: to + 1 }));
  }

  async function remove(fromOutline = false) {
    if (!active || !await confirm(t("lessons.confirmRemoveBlock"), t("lessons.removeStep"))) return;
    if (fromOutline) outline.close();
    const steps = draft.steps.filter(step => step.id !== active.id);
    const nextDraft = { ...draft, steps };
    stage(nextDraft);
    setSceneDirty(false);
    onSelect((steps[index] ?? steps[index - 1])?.id);
  }

  async function exportDraft() {
    if (imageUploading) return;
    setExporting(true);
    try {
      const current = stageSceneDraft();
      if (!current) return;
      readLesson(current, true);
      setError("");
      if (!await confirmExport(current)) return;
      await exportLesson(current, language, catalog, images);
    } catch (cause) {
      if (cause instanceof LessonValidationError) {
        select(cause.step ? draft.steps[cause.step - 1]?.id : undefined);
        setError(t(`lessons.validation.${cause.reason}`, { step: cause.step }));
      } else setError(t("lessons.exportError"));
    } finally { setExporting(false); }
  }

  const writingLabel = active
    ? writingText("lessons.stepHeading", { current: position.current,
      title: lessonSectionTitle(active, lessonDisplayLocale(editorLanguage), writingText("lessons.untitledSection")) })
    : writingText("lessons.details");
  const sceneTargetId = scene && targets.some(target => target.id === scene.targetId) ? scene.targetId : primarySceneModelId;
  const displayModelIds = settings.scene?.modelIds ?? modelIds;
  const displayTargetId = settings.scene?.targetId ?? sceneTargetId;
  const displayVisibleIds = settings.scene?.visibleIds ?? visibleIds;
  const hasModel = displayModelIds.length > 0 && displayModelIds.some(id => catalog.roots.some(model => model.id === id));
  const showModel = !!active && active.showModel !== false && hasModel;
  const renderScene = showModel || (settings.open && hasModel);
  const tags = useMemo(() => active ? sectionModelTags(active) : [], [active]);
  const loadedModelIds = [...new Set([...catalog.lessons.models(draft), ...displayModelIds])];
  const previousScene = previousStep?.kind === "text" ? lessonSceneStep(draft, index - 1) : previousStep;
  const savedIndex = findLessonSection(saved.steps, active?.id);
  const savedStep = saved.steps[savedIndex];
  const savedScene = savedStep?.kind === "text" ? lessonSceneStep(saved, savedIndex) : savedStep;
  const savedBaseline = savedStep ? savedScene ?? saved.scene : undefined;
  const savedModelIds = savedStep ? catalog.lessons.sceneModels(saved, savedBaseline) : [];
  const canCopyPreviousScene = !!previousScene && previousScene.targetId !== ""
    && catalog.lessons.sceneModels(draft, previousScene).length > 0;
  const tagAuthoring = useQuestionTagAuthoring({ tags, language: editorLanguage, onChange: updateModelTags }, active, updateActive);
  const saveError = t(saveFailed === "conflict" ? "lessons.saveConflict" : "lessons.saveError");
  const addStepButton = <button type="button" className="lesson-button" disabled={contentImageUploading} onClick={add}>{t("lessons.addStep")}</button>;
  return <StudyWorkspaceLayout mode="edit" modelVisible={renderScene} hasStep={!!active} sceneHostRef={setSceneFrame}
    outlineControl={outline}
    onScroll={() => sceneHandle.current?.resize()}
    background={sceneFrame && <EditorScene modelIds={loadedModelIds}
      scene={{ targetId: displayTargetId, visibleIds: displayVisibleIds, view: settings.scene ? settings.scene.view : scene?.view }}
      sectionId={active?.id ?? draft.id} sceneRef={sceneHandle}
      revealPart={settings.revealPart}
      tagAuthoring={showModel && !settings.open ? tagAuthoring : undefined}
      onHideStructures={ids => settings.open ? settings.editVisibility({ kind: "hide", ids }) : hideSceneStructures(ids)}
      onSceneChange={() => {
        markEdited();
        if (settings.open) settings.markMoved();
        else { setSceneDirty(true); setSaveNotice(""); }
      }}
      onReloadModel={settings.reload} reloadVersion={settings.reloadVersion} resetVersion={settings.resetVersion}
      frame={sceneFrame} settingsControlsHost={modelControlsHost}
      settingsActionsHost={modelActionsHost}
      inactive={!renderScene} />}
    header={<StudyEditorHeader title={lessonText(draft.title, outlineLocale.language, outlineLocale.fallback) || t("lessons.editor")}
      lesson={saved} headingRef={heading} onBack={onBack} backDisabled={imageUploading} cloud={cloud}
      language={editorLanguage} languages={draft.languages} languageDisabled={contentImageUploading} onLanguageChange={onLocaleChange}
      dirty={isDirty} saving={saving} exporting={exporting} actionsBlocked={settings.open || imageUploading}
      onSave={() => void save(true)} onExport={() => void exportDraft()} onStopEditing={onStopEditing} />}
    outline={<>
      <LessonOutlineDetails current={!active} disabled={contentImageUploading} onSelect={() => { outline.close(); select(); }} />
      <div className={`lesson-outline-section-heading`}>
        {outline.open && <h3>{t("lessons.sectionList")}</h3>}
        <button type="button" className={`controls-info lesson-outline-add`} aria-label={t("lessons.addStep")}
          title={t("lessons.addStep")} disabled={contentImageUploading} onClick={() => { outline.close(); add(); }} />
      </div>
      <LessonOutline compact={!outline.open} steps={draft.steps} selected={selected} locale={outlineLocale} disabled={contentImageUploading}
        onSelect={id => { outline.close(); select(id); }} onMove={move} onRemove={() => void remove(true)} />
    </>}
    beforeContent={<p className="sr-only" role="status">{orderStatus}</p>}
    notices={(saveFailed || error || (active ? active.sceneRef : draft.sceneRef)) && <div className={`lesson-author-alerts`}>
        {saveFailed && <p className="model-status model-error" role="alert">{saveError}</p>}
        {error && <p className="model-status model-error" role="alert">{error}</p>}
        {(active ? active.sceneRef : draft.sceneRef) && <p className="model-status model-error" role="status">{t("lessons.sceneFileUnavailable")}</p>}
      </div>}
    scene={null}
    document={<LessonContentPanel className={`lesson-author-document lesson-author-document--${active ? "step" : "details"}`} id={`lesson-author-writing`} inert={settings.open}
        aria-label={writingLabel}>
        <p className={`lesson-save-status sr-only`} role="status">{saveFailed ? saveError : saveNotice}</p>
        {active ? <>
          <LessonStepNavigation position={position}
            onPrevious={() => select(previousStep?.id)} previousDisabled={!previousStep || contentImageUploading}
            actions={nextStep
              ? <button className={`lesson-button`} disabled={contentImageUploading} onClick={() => select(nextStep.id)}>{t("lessons.next")}</button>
              : addStepButton} />
          <label className="sr-only" htmlFor={`lesson-write-title`} lang={editorLanguage}>{writingText("lessons.stepTitle")}</label>
          <input id={`lesson-write-title`} className={`lesson-write-title`} ref={titleField} value={active.title[editorLanguage]}
            placeholder={writingText("lessons.stepTitle")} lang={editorLanguage}
            onChange={event => updateActive({ ...active, title: { ...active.title, [editorLanguage]: event.target.value } })} />
        </> : <LessonDetails lesson={draft} language={editorLanguage} onChange={updateDraft}
          imageUpload={imageUpload} imageActionsDisabled={savingBlocks || imageUploading} onChooseImage={uploadLessonImage} />}
        {active && <LessonSectionEditor key={active.id} active={active} editorLanguage={editorLanguage} showModel={showModel}
          updateActive={updateActive} captureModelView={captureModelView} contentImageUploading={contentImageUploading} setContentImageUploading={setContentImageUploading} />}
        {!active && <LessonStepNavigation actions={addStepButton} />}
        {!draft.steps.length && <p className={`lesson-document-hint`}>{t("lessons.firstBlock")}</p>}
        {active && <div className={`lesson-management-actions`}>
          <button type="button" className={`lesson-button lesson-model-settings-trigger`} ref={modelSettingsTrigger}
            aria-controls={`lesson-model-settings`} aria-expanded={settings.open} onClick={openModelSettings}>{t("lessons.modelSettings")}</button>
          <button type="button" className={`lesson-button lesson-remove-block`} onClick={() => void remove()}>{t("lessons.removeStep")}</button>
        </div>}
      </LessonContentPanel>}
    inspector={<div className={`lesson-model-settings-slot`}>
      <section id={`lesson-model-settings`} className={`lesson-model-settings workspace-panel-surface`} data-open={settings.open}
        aria-hidden={!settings.open} inert={!settings.open}
        role="region" aria-labelledby={`lesson-model-settings-title`}>
        <LessonModelSetup catalog={catalog} targetId={displayTargetId} visibleIds={displayVisibleIds}
          selectedPart={settings.revealPart?.id} settingsOpen={settings.open} onCloseSettings={closeModelSettings}
          onApply={applyModelSettings} onChangeScene={settings.editVisibility}
          onSelectPart={(id, target) => settings.setRevealPart({ id, target })}
          controls={<>
            <div ref={setModelControlsHost} />
            <div className={`lesson-inspector-actions`} ref={setModelActionsHost}>
              <button className={`lesson-button`} disabled={!displayModelIds.length && !savedModelIds.length}
                onClick={resetScene}>{t("lessons.resetStudyScene")}</button>
              {canCopyPreviousScene && <button className={`lesson-button`} onClick={copyPreviousScene}>{t("lessons.copyPreviousScene")}</button>}
            </div>
          </>} />
      </section>
    </div>}
  />;
}
