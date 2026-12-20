import type { ReactNode, RefObject } from "react";
import type { StudyEditorProps } from "./project-workspace";
import { useLessonImages } from "./image-context";
import type { LessonImages } from "./images";
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Catalog, LessonSceneVisibilityEdit } from "../../shared/catalog/types";
import { translateMessage, useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import { emptyLessonText, LessonValidationError, lessonSceneFields, lessonSceneStep, lessonSnapshotFields, lessonText, readLesson } from "./contract";
import type { Lesson, LessonScene, LessonStep, ModelTag } from "./contract";
import { sectionModelTags } from "./model-tags";
import { EditorScene, resolveEditorScene } from "./editor-scene";
import type { EditorSceneHandle, StudyTagAuthoring } from "./editor-scene";
import { LessonModelSetup } from "./model-setup";
import { LessonDetails } from "./details-editor";
import { useLessonCoverUpload } from "./cover-upload";
import { newLessonId } from "./source";
import { findLessonSection, lessonSectionAt, lessonSectionTitle } from "./sections";
import { useLessonSceneVisibleIds } from "./viewer";
import { LessonOutline } from "./outline-editor";
import type { StudyWorkspaceVariant } from "./workspace";
import type { SceneView } from "../../shared/viewer/contracts";
import { LessonContentPanel, LessonOutlineDetails, LessonStepNavigation, StudyEditorHeader, StudyWorkspaceLayout, useStudyOutline } from "./workspace";
import { useLessonConfirm } from "./confirm";
import { lessonDisplayLocale } from "./locale";
import { restoreSavedScene } from "./saved-scene";

export type StudySectionEditor = {
  active: LessonStep;
  catalog: Catalog;
  editorLanguage: Language;
  showModel: boolean;
  tags: readonly ModelTag[];
  updateActive: (step: LessonStep) => void;
  updateModelTags: (tags: ModelTag[]) => void;
  captureModelView: () => SceneView | undefined;
  setContentImageUploading: (uploading: boolean) => void;
  settingsTrigger: RefObject<HTMLButtonElement | null>;
};

export function StudyEditor<T extends Lesson>({
  variant, catalog, lesson, saved, selected, outlineInitiallyOpen, saving, saveFailed, locale, onLocaleChange, onSelect, onChange,
  onDraftChange, onStopEditing, onBack, exitRef, exportLesson, renderSection, getTagAuthoring,
}: StudyEditorProps<T> & {
  variant: StudyWorkspaceVariant;
  exportLesson: (lesson: T, language: string, catalog: Catalog, fileImages?: LessonImages) => Promise<void>;
  renderSection: (editor: StudySectionEditor) => ReactNode;
  getTagAuthoring?: (base: StudyTagAuthoring, active: LessonStep, updateActive: StudySectionEditor["updateActive"]) => StudyTagAuthoring;
}) {
  const { language, t } = useLanguage();
  const { fileImages } = useLessonImages();
  const confirm = useLessonConfirm();
  const [draft, setDraft] = useState<T>(lesson);
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [draftDirty, setDraftDirty] = useState(() => JSON.stringify(lesson) !== JSON.stringify(saved));
  const [sceneDirty, setSceneDirty] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { imageUpload, imageUploading: coverUploading, uploadLessonImage } = useLessonCoverUpload(saving, updateDraft);
  const [contentImageUploading, setContentImageUploading] = useState(false);
  const imageUploading = coverUploading || contentImageUploading;
  const [revealPart, setRevealPart] = useState<{ id: string; target?: boolean }>();
  const [orderStatus, setOrderStatus] = useState("");
  const index = findLessonSection(draft.steps, selected);
  const outline = useStudyOutline(variant, "edit", outlineInitiallyOpen);
  const [sceneFrame, setSceneFrame] = useState<HTMLDivElement | null>(null);
  const [resetVersion, setResetVersion] = useState(0);
  const [modelReloadVersion, setModelReloadVersion] = useState(0);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [settingsScene, setSettingsScene] = useState<LessonScene & { modelIds: string[]; visibleIds: string[]; sceneRef?: string }>();
  const settingsSceneDirty = useRef(false);
  const originalSettingsScene = useRef<typeof settingsScene>(undefined);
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
  useEffect(() => { setDraft(lesson); }, [lesson]);
  useEffect(() => { setModelSettingsOpen(false); setSettingsScene(undefined); settingsSceneDirty.current = false; }, [selected]);
  const { step: active, previous: previousStep, next: nextStep, position } = lessonSectionAt(draft.steps, index);
  const primaryModelId = draft.modelIds?.[0] || draft.modelId;
  const scene = useMemo(() => resolveEditorScene(draft, index), [draft, index]);
  const modelIds = catalog.lessonSceneModels(draft, scene);
  const primarySceneModelId = modelIds[0] ?? primaryModelId;
  const visibleIds = useLessonSceneVisibleIds(catalog, scene);
  const modelKey = modelIds.join(",");
  const targets = useMemo(() => catalog.lessonTargets(modelKey.split(",")), [catalog, modelKey]);
  const isDirty = draftDirty || sceneDirty;
  const heading = useRef<HTMLHeadingElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const focusAdded = useRef<string | null>(null);
  const sceneHandle = useRef<EditorSceneHandle>(null);
  const editRevision = useRef(0);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    if (focusAdded.current && focusAdded.current === selected) {
      focusAdded.current = null;
      titleField.current?.focus();
    }
  }, [selected]);

  useImperativeHandle(exitRef, () => ({
    hasUnstagedChanges: () => sceneDirty || hasUnappliedSettings(),
    isUploading: () => imageUploading,
    save: async () => {
      if (hasUnappliedSettings()) {
        setError(t("lessons.applyModelSettingsBeforeExit"));
        return false;
      }
      return save(false);
    },
  }));

  function stage(next: T) {
    editRevision.current++;
    setError("");
    setSaveNotice("");
    setDraftDirty(true);
    const edited = { ...next, preloadModelIds: undefined };
    setDraft(edited);
    onDraftChange?.(edited);
    return edited;
  }

  function resetScene() {
    if (!active) return;
    const restored = restoreSavedScene(active, savedBaseline, savedModelIds);
    if (restored.kind !== "text") replaceSettingsScene(restored, savedModelIds, restored.sceneRef);
  }

  function updateDraft(patch: Partial<Omit<Lesson, "kind">>) {
    return stage({ ...draft, ...patch });
  }

  function captureSceneDraft(captureUnchanged = false): T | undefined {
    if ((!sceneDirty && !captureUnchanged) || !showModel) return draft;
    const snapshot = sceneHandle.current?.capture();
    if (!snapshot) { setError(t("lessons.sceneSaveUnavailable")); return; }
    const patch = lessonSceneFields({ targetId: sceneTargetId, ...snapshot }, modelIds);
    if (!active) return { ...draft, scene: patch, sceneRef: undefined };
    return { ...draft, steps: draft.steps.map(step => step.id === active.id
      ? { ...step, kind: "observe", ...patch }
      : step) };
  }

  function captureModelView() {
    const view = sceneHandle.current?.capture()?.view;
    if (!view) {
      setError(t("lessons.sceneSaveUnavailable"));
      return;
    }
    setError("");
    setSceneDirty(false);
    setResetVersion(value => value + 1);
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
    const live = sceneDirty ? sceneHandle.current?.capture() : undefined;
    if (sceneDirty && !live) { setError(t("lessons.sceneSaveUnavailable")); return; }
    const [, , nextVisibleIds] = catalog.editLessonSceneVisibility(modelIds, sceneTargetId, visibleIds, { kind: "hide", ids });
    const patch = lessonSceneFields({ targetId: sceneTargetId, visibleIds: nextVisibleIds, view: live?.view ?? scene?.view }, modelIds);
    setSceneDirty(false);
    if (!active) return updateDraft({ scene: patch });
    return updateActive({ ...active, kind: "observe", ...patch });
  }

  function reloadModel() {
    if (!settingsScene) return;
    const live = sceneHandle.current?.capture();
    if (!live) { setError(t("lessons.sceneSaveUnavailable")); return; }
    editRevision.current++;
    settingsSceneDirty.current = false;
    setSettingsScene({ ...settingsScene, view: live.view });
    setModelReloadVersion(value => value + 1);
  }

  async function applyModelSettings() {
    if (!active || !settingsScene) return;
    const nextModelIds = settingsScene.modelIds;
    const currentModelIds = scene?.modelIds ?? modelIds;
    const removedRoots = currentModelIds.filter(id => !nextModelIds.includes(id));
    if (removedRoots.length && (scene?.targetId || scene?.view || scene?.visibleIds?.length)
      && !await confirm(t("lessons.confirmSceneReset"), t("lessons.continue"))) return;
    const live = settingsSceneDirty.current && nextModelIds.length ? sceneHandle.current?.capture() : undefined;
    if (settingsSceneDirty.current && nextModelIds.length && !live) { setError(t("lessons.sceneSaveUnavailable")); return; }
    const patch = lessonSceneFields(nextModelIds.length ? {
      targetId: settingsScene.targetId,
      visibleIds: settingsScene.visibleIds,
      view: live?.view ?? settingsScene.view,
      sceneRef: live ? undefined : settingsScene.sceneRef,
    } : undefined, nextModelIds);
    setSceneDirty(false);
    updateActive({ ...active, kind: "observe", showModel: undefined, ...patch });
    closeModelSettings();
  }

  function updateSettingsVisibility(edit: LessonSceneVisibilityEdit) {
    if (!settingsScene) return false;
    const live = settingsSceneDirty.current ? sceneHandle.current?.capture() : undefined;
    if (settingsSceneDirty.current && !live) { setError(t("lessons.sceneSaveUnavailable")); return false; }
    const [nextModelIds, targetId, nextVisibleIds] = catalog.editLessonSceneVisibility(settingsScene.modelIds, settingsScene.targetId,
      settingsScene.visibleIds, edit);
    editRevision.current++;
    settingsSceneDirty.current = false;
    setSettingsScene({ ...settingsScene, modelIds: nextModelIds, targetId,
      visibleIds: nextVisibleIds, view: live?.view ?? settingsScene.view, sceneRef: undefined });
    return true;
  }

  function replaceSettingsScene(source: LessonScene, ids: string[], sceneRef?: string) {
    editRevision.current++;
    settingsSceneDirty.current = false;
    setError("");
    setRevealPart(undefined);
    setSettingsScene({ modelIds: ids, targetId: source.targetId, view: source.view,
      visibleIds: catalog.lessonSceneVisibleIds(source), sceneRef });
    setResetVersion(value => value + 1);
  }

  function openModelSettings() {
    const live = sceneDirty ? sceneHandle.current?.capture() : undefined;
    if (!stageSceneDraft()) return;
    settingsSceneDirty.current = false;
    const initial = { modelIds: [...modelIds], targetId: sceneTargetId,
      visibleIds: [...(live?.visibleIds ?? visibleIds)], view: live?.view ?? scene?.view, sceneRef: active?.sceneRef };
    originalSettingsScene.current = initial;
    setSettingsScene(initial);
    setModelSettingsOpen(true);
  }

  function closeModelSettings() {
    setModelSettingsOpen(false);
    setSettingsScene(undefined);
    settingsSceneDirty.current = false;
    originalSettingsScene.current = undefined;
    setRevealPart(undefined);
    setResetVersion(value => value + 1);
    requestAnimationFrame(() => (modelSettingsTrigger.current ?? heading.current)?.focus({ preventScroll: true }));
  }

  function hasUnappliedSettings() {
    return modelSettingsOpen && (settingsSceneDirty.current || settingsScene !== originalSettingsScene.current);
  }

  function select(id?: string) {
    if (!stageSceneDraft()) return;
    setError("");
    setSaveNotice("");
    setRevealPart(undefined);
    onSelect(id);
  }

  function copyPreviousScene() {
    if (!active || index < 1) return;
    const source = previousScene;
    if (!source) return;
    const copiedModels = catalog.lessonSceneModels(draft, source);
    if (!copiedModels.length) return;
    replaceSettingsScene(source, copiedModels);
  }

  async function save(captureUnchanged: boolean) {
    if (saving || imageUploading) return false;
    const revision = editRevision.current;
    const capturedDraft = captureSceneDraft(captureUnchanged);
    if (!capturedDraft) return false;
    const nextDraft = capturedDraft === draft ? draft : { ...capturedDraft, preloadModelIds: undefined };
    const success = await onChange(nextDraft);
    if (!success || editRevision.current !== revision) return false;
    setDraft(nextDraft);
    setDraftDirty(false);
    setSceneDirty(false);
    setSaveNotice(t(variant === "quiz" ? "quiz.saved" : "lessons.lessonSaved"));
    return true;
  }

  function add() {
    const current = stageSceneDraft();
    if (!current) return;
    const step: LessonStep = { id: newLessonId(), title: emptyLessonText, instruction: emptyLessonText,
      kind: "observe", mode: variant === "quiz" ? "questions" : "content", modelIds: [], targetId: "" };
    const nextDraft = { ...current, steps: [...current.steps, step] };
    stage(nextDraft);
    setSceneDirty(false);
    setRevealPart(undefined);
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
      await exportLesson(current, language, catalog, fileImages);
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
  const displayModelIds = settingsScene?.modelIds ?? modelIds;
  const displayTargetId = settingsScene?.targetId ?? sceneTargetId;
  const displayVisibleIds = settingsScene?.visibleIds ?? visibleIds;
  const hasModel = displayModelIds.length > 0 && displayModelIds.some(id => catalog.roots.some(model => model.id === id));
  const showModel = !!active && active.showModel !== false && hasModel;
  const renderScene = showModel || (modelSettingsOpen && hasModel);
  const tags = useMemo(() => active ? sectionModelTags(active) : [], [active]);
  const loadedModelIds = [...new Set([...catalog.lessonModels(draft), ...displayModelIds])];
  const previousScene = previousStep?.kind === "text" ? lessonSceneStep(draft, index - 1) : previousStep;
  const savedIndex = findLessonSection(saved.steps, active?.id);
  const savedStep = saved.steps[savedIndex];
  const savedScene = savedStep?.kind === "text" ? lessonSceneStep(saved, savedIndex) : savedStep;
  const savedBaseline = savedStep ? savedScene ?? saved.scene : undefined;
  const savedModelIds = savedStep ? catalog.lessonSceneModels(saved, savedBaseline) : [];
  const canCopyPreviousScene = !!previousScene && previousScene.targetId !== ""
    && catalog.lessonSceneModels(draft, previousScene).length > 0;
  const baseTagAuthoring = { tags, language: editorLanguage, onChange: updateModelTags };
  const tagAuthoring = active && showModel && !modelSettingsOpen
    ? getTagAuthoring?.(baseTagAuthoring, active, updateActive) ?? baseTagAuthoring : undefined;
  const saveError = t(variant === "quiz" ? "quiz.saveError" : "lessons.saveError");
  return <StudyWorkspaceLayout mode="edit" modelVisible={renderScene} hasStep={!!active} sceneHostRef={setSceneFrame}
    outlineControl={outline}
    onScroll={() => sceneHandle.current?.resize()}
    background={sceneFrame && <EditorScene variant={variant} modelIds={loadedModelIds}
      scene={{ targetId: displayTargetId, visibleIds: displayVisibleIds, view: settingsScene ? settingsScene.view : scene?.view }}
      sectionId={active?.id ?? draft.id} sceneRef={sceneHandle}
      revealPart={revealPart}
      tagAuthoring={tagAuthoring}
      onHideStructures={ids => modelSettingsOpen ? updateSettingsVisibility({ kind: "hide", ids }) : hideSceneStructures(ids)}
      onSceneChange={() => {
        editRevision.current++;
        if (modelSettingsOpen) settingsSceneDirty.current = true;
        else { setSceneDirty(true); setSaveNotice(""); }
      }}
      onReloadModel={reloadModel} reloadVersion={modelReloadVersion} resetVersion={resetVersion}
      frame={sceneFrame} settingsControlsHost={modelControlsHost}
      settingsActionsHost={modelActionsHost}
      inactive={!renderScene} />}
    header={<StudyEditorHeader title={lessonText(draft.title, outlineLocale.language, outlineLocale.fallback) || t(variant === "quiz" ? "quiz.editor" : "lessons.editor")}
      lesson={saved} headingRef={heading} onBack={onBack} backDisabled={saving || imageUploading}
      language={editorLanguage} languages={draft.languages} onLanguageChange={onLocaleChange}
      dirty={isDirty} saving={saving} exporting={exporting} actionsBlocked={modelSettingsOpen || imageUploading}
      onSave={() => void save(true)} onExport={() => void exportDraft()} onStopEditing={onStopEditing} />}
    outline={<>
      <LessonOutlineDetails current={!active} onSelect={() => { outline.close(); select(); }} />
      <div className={`${variant}-outline-section-heading`}>
        {outline.open && <h3>{t("lessons.sectionList")}</h3>}
        <button type="button" className={`controls-info ${variant}-outline-add`} aria-label={t("lessons.addStep")}
          title={t("lessons.addStep")} onClick={() => { outline.close(); add(); }} />
      </div>
      <LessonOutline variant={variant} compact={!outline.open} steps={draft.steps} selected={selected} locale={outlineLocale}
        onSelect={id => { outline.close(); select(id); }} onMove={move} onRemove={() => void remove(true)} />
    </>}
    beforeContent={<p className="sr-only" role="status">{orderStatus}</p>}
    notices={(saveFailed || error || (active ? active.sceneRef : draft.sceneRef)) && <div className={`${variant}-author-alerts`}>
        {saveFailed && <p className="model-status model-error" role="alert">{saveError}</p>}
        {error && <p className="model-status model-error" role="alert">{error}</p>}
        {(active ? active.sceneRef : draft.sceneRef) && <p className="model-status model-error" role="status">{t("lessons.sceneFileUnavailable")}</p>}
      </div>}
    scene={null}
    document={<LessonContentPanel className={`${variant}-author-document ${variant}-author-document--${active ? "step" : "details"}`} id={`${variant}-author-writing`} inert={modelSettingsOpen}
        aria-label={writingLabel}>
        <p className={`${variant}-save-status sr-only`} role="status">{saveFailed ? saveError : saveNotice}</p>
        {active ? <>
          <LessonStepNavigation position={position}
            onPrevious={() => select(previousStep?.id)} previousDisabled={!previousStep}
            actions={nextStep
              ? <button className={`${variant}-button`} onClick={() => select(nextStep.id)}>{t("lessons.next")}</button>
              : <button type="button" className={`${variant}-button`} onClick={add}>{t("lessons.addStep")}</button>} />
          <label className="sr-only" htmlFor={`${variant}-write-title`} lang={editorLanguage}>{writingText("lessons.stepTitle")}</label>
          <input id={`${variant}-write-title`} className={`${variant}-write-title`} ref={titleField} value={active.title[editorLanguage]}
            placeholder={writingText("lessons.stepTitle")} lang={editorLanguage}
            onChange={event => updateActive({ ...active, title: { ...active.title, [editorLanguage]: event.target.value } })} />
        </> : <LessonDetails variant={variant} lesson={draft} language={editorLanguage} onChange={updateDraft}
          imageUpload={imageUpload} imageActionsDisabled={saving || imageUploading} onChooseImage={uploadLessonImage} />}
        {active && renderSection({ active, catalog, editorLanguage, showModel, tags, updateActive,
          updateModelTags, captureModelView, setContentImageUploading, settingsTrigger: modelSettingsTrigger })}
        {!active && <LessonStepNavigation actions={<button type="button" className={`${variant}-button`} onClick={add}>{t("lessons.addStep")}</button>} />}
        {!draft.steps.length && <p className={`${variant}-document-hint`}>{t(variant === "quiz" ? "quiz.firstSection" : "lessons.firstBlock")}</p>}
        {active && <div className={`${variant}-management-actions`}>
          <button type="button" className={`${variant}-button ${variant}-model-settings-trigger`} ref={modelSettingsTrigger}
            aria-controls={`${variant}-model-settings`} aria-expanded={modelSettingsOpen} onClick={openModelSettings}>{t("lessons.modelSettings")}</button>
          <button type="button" className={`${variant}-button ${variant}-remove-block`} onClick={() => void remove()}>{t("lessons.removeStep")}</button>
        </div>}
      </LessonContentPanel>}
    inspector={<div className={`${variant}-model-settings-slot`}>
      <section id={`${variant}-model-settings`} className={`${variant}-model-settings workspace-panel-surface`} data-open={modelSettingsOpen}
        aria-hidden={!modelSettingsOpen} inert={!modelSettingsOpen}
        role="region" aria-labelledby={`${variant}-model-settings-title`}>
        <LessonModelSetup variant={variant} catalog={catalog} targetId={displayTargetId} visibleIds={displayVisibleIds}
          selectedPart={revealPart?.id} settingsOpen={modelSettingsOpen} onCloseSettings={closeModelSettings}
          onApply={applyModelSettings} onChangeScene={updateSettingsVisibility}
          onSelectPart={(id, target) => setRevealPart({ id, target })}
          controls={<>
            <div ref={setModelControlsHost} />
            <div className={`${variant}-inspector-actions`} ref={setModelActionsHost}>
              <button className={`${variant}-button`} disabled={!displayModelIds.length && !savedModelIds.length}
                onClick={resetScene}>{t("lessons.resetStudyScene")}</button>
              {canCopyPreviousScene && <button className={`${variant}-button`} onClick={copyPreviousScene}>{t("lessons.copyPreviousScene")}</button>}
            </div>
          </>} />
      </section>
    </div>}
  />;
}
