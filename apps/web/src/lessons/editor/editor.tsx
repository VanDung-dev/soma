import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Catalog, LessonSceneVisibilityEdit } from "../../catalog/types";
import { translateMessage, useLanguage } from "../../i18n";
import type { Language } from "../../i18n";
import { emptyLessonText, LessonValidationError, lessonMode, lessonSceneFields, lessonSceneStep, lessonSnapshotFields, lessonText, readLesson, withLessonSectionMode } from "../shared/contract";
import type { Lesson, LessonScene, LessonStep } from "../shared/contract";
import { EditorScene } from "./editor-scene";
import type { EditorSceneHandle } from "./editor-scene";
import { LessonModelSetup } from "./model-setup";
import { LessonDetails } from "./details";
import type { LessonImageField, LessonImageUpload } from "./cover-editor";
import { LessonStepTabs } from "./step-tabs";
import { LessonQuestionEditor } from "./question-editor";
import { exportLesson, newLessonId } from "../shared/source";
import { findLessonSection, lessonSectionAt, lessonSectionTitle, resolveLessonSectionScene } from "../shared/sections";
import { useLessonSceneVisibleIds } from "../shared/viewer";
import { LessonOutline } from "./outline";
import { LessonContentPanel, LessonHeader, LessonOutlinePanel, LessonStepNavigation, LessonWorkspaceLayout } from "../shared/workspace";
import { useLessonConfirm } from "../shared/confirm";
import { useLessonImages } from "../shared/image-context";
import { defaultImageCrop } from "../shared/image-crop";
import { restoreSavedScene } from "./saved-scene";

const RichEditor = lazy(() => import("./rich-editor"));

export function LessonEditor({ catalog, lesson, saved, selected, saving, saveFailed, initialLocale, onSelect, onChange, onDraftChange, onPreview, onBack }: {
  catalog: Catalog;
  lesson: Lesson;
  saved: Lesson;
  selected?: string;
  saving: boolean;
  saveFailed: boolean;
  initialLocale?: Language;
  onSelect: (id?: string) => void;
  onChange: (lesson: Lesson) => Promise<boolean>;
  onDraftChange?: (lesson: Lesson) => void;
  onPreview: (lesson: Lesson, locale: Language) => void;
  onBack: (lesson: Lesson) => void;
}) {
  const { language, t } = useLanguage();
  const confirm = useLessonConfirm();
  const images = useLessonImages();
  const [draft, setDraft] = useState<Lesson>(lesson);
  const [locale, setLocale] = useState<Language | undefined>(initialLocale);
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [draftDirty, setDraftDirty] = useState(() => JSON.stringify(lesson) !== JSON.stringify(saved));
  const [sceneDirty, setSceneDirty] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [imageUpload, setImageUpload] = useState<LessonImageUpload>();
  const imageUploading = !!imageUpload?.stage;
  const [revealPart, setRevealPart] = useState<{ id: string; target?: boolean }>();
  const [orderStatus, setOrderStatus] = useState("");
  const [sceneFrame, setSceneFrame] = useState<HTMLDivElement | null>(null);
  const [resetVersion, setResetVersion] = useState(0);
  const [modelReloadVersion, setModelReloadVersion] = useState(0);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [settingsScene, setSettingsScene] = useState<LessonScene & { modelIds: string[]; visibleIds: string[]; sceneRef?: string }>();
  const settingsSceneDirty = useRef(false);
  const [modelControlsHost, setModelControlsHost] = useState<HTMLDivElement | null>(null);
  const [modelActionsHost, setModelActionsHost] = useState<HTMLDivElement | null>(null);
  const modelSettingsTrigger = useRef<HTMLButtonElement>(null);
  const editorLanguage = locale ?? language;
  const writingText: typeof t = (key, values) => translateMessage(key, editorLanguage, values);
  useEffect(() => {
    if (draft.languages?.length === 1 && editorLanguage !== draft.languages[0]) {
      setLocale(draft.languages[0]);
    }
  }, [draft.languages, editorLanguage]);
  useEffect(() => { setDraft(lesson); }, [lesson]);
  useEffect(() => { setModelSettingsOpen(false); setSettingsScene(undefined); settingsSceneDirty.current = false; }, [selected]);
  const index = findLessonSection(draft.steps, selected);
  const { step: active, previous: previousStep, next: nextStep, position } = lessonSectionAt(draft.steps, index);
  const primaryModelId = draft.modelIds?.[0] || draft.modelId;
  const scene = useMemo(() => resolveLessonSectionScene(draft, index, "edit"), [draft, index]);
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

  function stage(next: Lesson) {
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

  function updateDraft(patch: Partial<Lesson>) {
    return stage({ ...draft, ...patch });
  }

  const stageLessonImage = useEffectEvent((field: LessonImageField, path: string) => {
    const cropField = field === "cover" ? "coverCrop" : "schoolLogoCrop";
    updateDraft({ [field]: path, [cropField]: { ...defaultImageCrop } });
  });

  async function uploadLessonImage(field: LessonImageField, file: File) {
    if (saving || imageUploading) return;
    setImageUpload({ field, stage: "preparing" });
    try {
      const url = await images.add(file, stage => setImageUpload({ field, stage }));
      const path = images.paths.get(url);
      if (!path) throw new Error("Lesson image was not stored");
      stageLessonImage(field, path);
      setImageUpload(undefined);
    } catch (cause) {
      console.error("Lesson image upload failed", cause);
      setImageUpload({ field, error: String(cause) });
    }
  }

  function captureSceneDraft(captureUnchanged = false): Lesson | undefined {
    if ((!sceneDirty && !captureUnchanged) || !showModel) return draft;
    const snapshot = sceneHandle.current?.capture();
    if (!snapshot) { setError(t("lessons.sceneSaveUnavailable")); return; }
    const patch = lessonSceneFields({ targetId: sceneTargetId, ...snapshot }, modelIds);
    if (!active) return { ...draft, scene: patch, sceneRef: undefined };
    return { ...draft, steps: draft.steps.map(step => step.id === active.id
      ? { ...step, kind: "observe", ...patch }
      : step) };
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
    settingsSceneDirty.current = false;
    setSettingsScene({ ...settingsScene, modelIds: nextModelIds, targetId,
      visibleIds: nextVisibleIds, view: live?.view ?? settingsScene.view, sceneRef: undefined });
    return true;
  }

  function replaceSettingsScene(source: LessonScene, ids: string[], sceneRef?: string) {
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
    setSettingsScene({ modelIds: [...modelIds], targetId: sceneTargetId,
      visibleIds: [...(live?.visibleIds ?? visibleIds)], view: live?.view ?? scene?.view, sceneRef: active?.sceneRef });
    setModelSettingsOpen(true);
  }

  function closeModelSettings() {
    setModelSettingsOpen(false);
    setSettingsScene(undefined);
    settingsSceneDirty.current = false;
    setRevealPart(undefined);
    setResetVersion(value => value + 1);
    requestAnimationFrame(() => (modelSettingsTrigger.current ?? heading.current)?.focus({ preventScroll: true }));
  }

  function select(id?: string) {
    if (!stageSceneDraft()) return;
    setError("");
    setSaveNotice("");
    setRevealPart(undefined);
    onSelect(id);
  }

  function exit() {
    if (saving || imageUploading) return;
    const current = stageSceneDraft();
    if (current) onBack(current);
  }

  function preview() {
    if (saving || imageUploading) return;
    const current = stageSceneDraft();
    if (current) onPreview(current, editorLanguage);
  }

  function copyPreviousScene() {
    if (!active || index < 1) return;
    const source = previousScene;
    if (!source) return;
    const copiedModels = catalog.lessonSceneModels(draft, source);
    if (!copiedModels.length) return;
    replaceSettingsScene(source, copiedModels);
  }

  async function save() {
    if (saving || imageUploading) return;
    const revision = editRevision.current;
    const capturedDraft = captureSceneDraft(true);
    if (!capturedDraft) return;
    const nextDraft = capturedDraft === draft ? draft : { ...capturedDraft, preloadModelIds: undefined };
    const success = await onChange(nextDraft);
    if (success && editRevision.current === revision) {
      setDraft(nextDraft);
      setDraftDirty(false);
      setSceneDirty(false);
      setSaveNotice(t("lessons.lessonSaved"));
    }
  }

  function add() {
    const current = stageSceneDraft();
    if (!current) return;
    const step: LessonStep = { id: newLessonId(), title: emptyLessonText, instruction: emptyLessonText,
      kind: "observe", mode: "content", modelIds: [], targetId: "" };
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
    setOrderStatus(t("lessons.stepMoved", { name: lessonSectionTitle(step, language, t("lessons.untitledSection")), position: to + 1 }));
  }

  async function remove() {
    if (!active || !await confirm(t("lessons.confirmRemoveBlock"), t("lessons.removeStep"))) return;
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
      await exportLesson(current, language, catalog);
    } catch (cause) {
      if (cause instanceof LessonValidationError) {
        select(cause.step ? draft.steps[cause.step - 1]?.id : undefined);
        setError(t(`lessons.validation.${cause.reason}`, { step: cause.step }));
      } else setError(t("lessons.exportError"));
    } finally { setExporting(false); }
  }

  const writingLabel = active
    ? writingText("lessons.stepHeading", { current: position.current,
      title: lessonSectionTitle(active, editorLanguage, writingText("lessons.untitledSection")) })
    : writingText("lessons.details");
  const sceneTargetId = scene && targets.some(target => target.id === scene.targetId) ? scene.targetId : primarySceneModelId;
  const displayModelIds = settingsScene?.modelIds ?? modelIds;
  const displayTargetId = settingsScene?.targetId ?? sceneTargetId;
  const displayVisibleIds = settingsScene?.visibleIds ?? visibleIds;
  const hasModel = displayModelIds.length > 0 && displayModelIds.some(id => catalog.roots.some(model => model.id === id));
  const showModel = !!active && active.showModel !== false && hasModel;
  const renderScene = showModel || (modelSettingsOpen && hasModel);
  const loadedModelIds = [...new Set([...catalog.lessonModels(draft), ...displayModelIds])];
  const previousScene = previousStep?.kind === "text" ? lessonSceneStep(draft, index - 1) : previousStep;
  const savedIndex = findLessonSection(saved.steps, active?.id);
  const savedStep = saved.steps[savedIndex];
  const savedScene = savedStep?.kind === "text" ? lessonSceneStep(saved, savedIndex) : savedStep;
  const savedBaseline = savedStep ? savedScene ?? saved.scene : undefined;
  const savedModelIds = savedStep ? catalog.lessonSceneModels(saved, savedBaseline) : [];
  const canCopyPreviousScene = !!previousScene && previousScene.targetId !== ""
    && catalog.lessonSceneModels(draft, previousScene).length > 0;
  return <LessonWorkspaceLayout mode="edit" modelVisible={renderScene} hasStep={!!active} sceneHostRef={setSceneFrame}
    onScroll={() => sceneHandle.current?.resize()}
    background={sceneFrame && <EditorScene modelIds={loadedModelIds}
      scene={{ targetId: displayTargetId, visibleIds: displayVisibleIds, view: settingsScene ? settingsScene.view : scene?.view }}
      sectionId={active?.id ?? draft.id} sceneRef={sceneHandle}
      revealPart={revealPart}
      onHideStructures={ids => modelSettingsOpen ? updateSettingsVisibility({ kind: "hide", ids }) : hideSceneStructures(ids)}
      onSceneChange={() => { if (modelSettingsOpen) settingsSceneDirty.current = true;
        else { editRevision.current++; setSceneDirty(true); setSaveNotice(""); } }}
      onReloadModel={reloadModel} reloadVersion={modelReloadVersion} resetVersion={resetVersion}
      frame={sceneFrame} settingsControlsHost={modelControlsHost}
      settingsActionsHost={modelActionsHost}
      inactive={!renderScene} />}
    header={<LessonHeader title={lessonText(draft.title, language) || t("lessons.editor")}
      subtitle={<p className="lesson-writing-language" role="status">{t("lessons.writingLanguage")}: <strong lang={editorLanguage}>{editorLanguage === "vi" ? "Tiếng Việt" : "English"}</strong></p>}
      lesson={saved} headingRef={heading}
      onBack={exit} backDisabled={saving || imageUploading}
      navigation={<button className="lesson-button lesson-primary" aria-label={t(isDirty ? "lessons.saveLesson" : "lessons.savedShort")}
          data-saved={!isDirty} disabled={!isDirty || saving || modelSettingsOpen || imageUploading} aria-busy={saving} onClick={save}>
          <span className="lesson-action-full">{t(isDirty ? "lessons.saveLesson" : "lessons.savedShort")}</span>
          <span className="lesson-action-short">{t(isDirty ? "lessons.saveLessonShort" : "lessons.savedShort")}</span>
        </button>}
      actions={<>
        <div className="lesson-languages" role="group" aria-label={t("lessons.writingLanguage")}>
          {(["vi", "en"] as const).map(value => {
            const isConfigured = !draft.languages || draft.languages.includes(value);
            return <button key={value} type="button" aria-pressed={editorLanguage === value}
              disabled={!isConfigured}
              aria-label={value === "vi" ? "Tiếng Việt" : "English"}
              title={!isConfigured ? t("lessons.languageDisabled") : (value === "vi" ? "Tiếng Việt" : "English")}
              onClick={() => { if (isConfigured) setLocale(value); }}>{value.toUpperCase()}</button>;
          })}
        </div>
        <button className="lesson-button" aria-label={t("lessons.export")} disabled={exporting || modelSettingsOpen || imageUploading} aria-busy={exporting} onClick={() => void exportDraft()}>
          <span className="lesson-action-full">{t("lessons.export")}</span><span className="lesson-action-short">{t("lessons.exportShort")}</span>
        </button>
        <button className="lesson-button lesson-primary" aria-label={t("lessons.preview")} disabled={modelSettingsOpen || imageUploading} onClick={preview}>
          <span className="lesson-action-full">{t("lessons.preview")}</span><span className="lesson-action-short">{t("lessons.previewShort")}</span>
        </button>
      </>} />}
    outline={<LessonOutlinePanel id="lesson-author-outline">
        <button className="lesson-outline-row lesson-outline-details" aria-current={!active ? "true" : undefined} onClick={() => select()}>
          <span className="lesson-outline-label">{t("lessons.details")}</span>
        </button>
        <div className="lesson-outline-section-heading">
          <h3>{t("lessons.sectionList")}</h3>
          <button type="button" className="controls-info lesson-outline-add" aria-label={t("lessons.addStep")}
            title={t("lessons.addStep")} onClick={add} />
        </div>
        <LessonOutline steps={draft.steps} selected={selected} onSelect={select} onMove={move} onRemove={remove} />
    </LessonOutlinePanel>}
    beforeContent={<p className="sr-only" role="status">{orderStatus}</p>}
    notices={(saveFailed || error || (active ? active.sceneRef : draft.sceneRef)) && <div className="lesson-author-alerts">
        {saveFailed && <p className="model-status model-error" role="alert">{t("lessons.saveError")}</p>}
        {error && <p className="model-status model-error" role="alert">{error}</p>}
        {(active ? active.sceneRef : draft.sceneRef) && <p className="model-status model-error" role="status">{t("lessons.sceneFileUnavailable")}</p>}
      </div>}
    scene={null}
    document={<LessonContentPanel className={`lesson-author-document lesson-author-document--${active ? "step" : "details"}`} id="lesson-author-writing" inert={modelSettingsOpen}
        aria-label={writingLabel}>
        <p className="lesson-save-status sr-only" role="status">{saveFailed ? t("lessons.saveError") : saveNotice}</p>
        {active ? <>
          <LessonStepNavigation position={position}
            onPrevious={() => select(previousStep?.id)} previousDisabled={!previousStep}
            actions={nextStep
              ? <button className="lesson-button" onClick={() => select(nextStep.id)}>{t("lessons.next")}</button>
              : <button type="button" className="lesson-button" onClick={add}>{t("lessons.addStep")}</button>} />
          <label className="sr-only" htmlFor="lesson-write-title" lang={editorLanguage}>{writingText("lessons.stepTitle")}</label>
          <input id="lesson-write-title" className="lesson-write-title" ref={titleField} value={active.title[editorLanguage]}
            placeholder={writingText("lessons.stepTitle")} lang={editorLanguage}
            onChange={event => updateActive({ ...active, title: { ...active.title, [editorLanguage]: event.target.value } })} />
        </> : <LessonDetails lesson={draft} language={editorLanguage} onChange={updateDraft}
          imageUpload={imageUpload} imageActionsDisabled={saving || imageUploading} onChooseImage={uploadLessonImage} />}
        {active?.questionRef && <p className="model-status model-error" role="status">{t("lessons.questionFileUnavailable")}</p>}
        {active && <LessonStepTabs key={active.id}
          initialTab={() => active.mode === "questions" || lessonMode(active) === "questions" ? "questions" : "content"}
          content={<Suspense fallback={<p role="status">{t("lessons.loadingEditor")}</p>}>
            <RichEditor key={editorLanguage} value={active.instruction} language={editorLanguage} label={writingText("lessons.instruction")}
              onChange={instruction => updateActive(withLessonSectionMode({ ...active, instruction }))} />
          </Suspense>}
          questions={<LessonQuestionEditor questions={active.questions ?? []} locale={editorLanguage}
            onChange={questions => updateActive(withLessonSectionMode({ ...active, questions, questionRef: undefined }))} />} />}
        {!draft.steps.length && <>
          <LessonStepNavigation actions={<button type="button" className="lesson-button" onClick={add}>{t("lessons.addStep")}</button>} />
          <p className="lesson-document-hint">{t("lessons.firstBlock")}</p>
        </>}
        {active && <div className="lesson-management-actions">
          <button type="button" className="lesson-button lesson-model-settings-trigger" ref={modelSettingsTrigger}
            aria-controls="lesson-model-settings" aria-expanded={modelSettingsOpen} onClick={openModelSettings}>{t("lessons.modelSettings")}</button>
          <button type="button" className="lesson-button lesson-remove-block" onClick={remove}>{t("lessons.removeStep")}</button>
        </div>}
      </LessonContentPanel>}
    inspector={<div className="lesson-model-settings-slot">
      <section id="lesson-model-settings" className="lesson-model-settings workspace-panel-surface" data-open={modelSettingsOpen}
        aria-hidden={!modelSettingsOpen} inert={!modelSettingsOpen}
        role="region" aria-labelledby="lesson-model-settings-title">
        <LessonModelSetup catalog={catalog} targetId={displayTargetId} visibleIds={displayVisibleIds}
          selectedPart={revealPart?.id} settingsOpen={modelSettingsOpen} onCloseSettings={closeModelSettings}
          onApply={applyModelSettings} onChangeScene={updateSettingsVisibility}
          onSelectPart={(id, target) => setRevealPart({ id, target })}
          controls={<>
            <div ref={setModelControlsHost} />
            <div className="lesson-inspector-actions" ref={setModelActionsHost}>
              <button className="lesson-button" disabled={!displayModelIds.length && !savedModelIds.length}
                onClick={resetScene}>{t("lessons.resetStudyScene")}</button>
              {canCopyPreviousScene && <button className="lesson-button" onClick={copyPreviousScene}>{t("lessons.copyPreviousScene")}</button>}
            </div>
          </>} />
      </section>
    </div>}
  />;
}
