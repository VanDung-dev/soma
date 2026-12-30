import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEventHandler, ReactNode, Ref, UIEventHandler } from "react";
import { LineIcon } from "../../../shared/ui/icons";
import { languageNames, useLanguage } from "../../../shared/i18n";
import type { Language } from "../../../shared/i18n";
import { WorkspaceLayout, WorkspaceMenu } from "../../../shared/ui/workspace-layout";
import { SettingsSwitch } from "../../../shared/ui/controls";
import type { Lesson, LessonStep, LessonLocale } from "../contract";
import type { LessonWorkspaceMode } from "./screen";
import { studyFileExtension } from "../contract";
import { lessonSectionTitle } from "../sections";
import { LessonTimestamps } from "./timestamps";
import "./workspace.css";

const StudyWorkspaceContext = createContext<LessonWorkspaceMode>("edit");

export function useStudyOutline(mode: LessonWorkspaceMode, initiallyOpen = false) {
  const id = `lesson-${mode === "edit" ? "author" : "reader"}-outline`;
  const [open, setOpen] = useState(initiallyOpen);
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const current = panel.current?.querySelector<HTMLButtonElement>('button[aria-current="true"]:enabled');
    (current ?? panel.current?.querySelector("button"))?.focus();
  }, [open]);

  function close(restoreFocus = true) {
    if (!open) return;
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }

  function toggle() {
    if (open) close();
    else setOpen(true);
  }

  return { id, open, panel, trigger, close, toggle };
}

type StudyOutlineControl = ReturnType<typeof useStudyOutline>;

export function StudyWorkspaceLayout({
  mode, header, background, outline, outlineControl, modelVisible, hasStep, bodyRef, onScroll, beforeContent, notices,
  scene, sceneHostRef, modelRegionId, document, inspector,
}: {
  mode: LessonWorkspaceMode;
  header: ReactNode;
  background?: ReactNode;
  outline: ReactNode;
  outlineControl: StudyOutlineControl;
  modelVisible: boolean;
  hasStep?: boolean;
  bodyRef?: Ref<HTMLDivElement>;
  onScroll?: UIEventHandler<HTMLDivElement>;
  beforeContent?: ReactNode;
  notices?: ReactNode;
  scene: ReactNode;
  sceneHostRef?: Ref<HTMLDivElement>;
  modelRegionId?: string;
  document: ReactNode;
  inspector?: ReactNode;
}) {
  const { t } = useLanguage();
  const editing = mode === "edit";
  const ModelRegion = editing ? "div" : "section";
  return <StudyWorkspaceContext value={mode}>
    <WorkspaceLayout className={`lesson-workspace-shell ${editing ? `lesson-editor study-shell` : `lesson-player`}`}
      data-study-mode={mode} onKeyDown={event => {
        if (!outlineControl.open || event.defaultPrevented || event.nativeEvent.isComposing || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        outlineControl.close();
      }}
      onClickCapture={event => {
        if (!outlineControl.open || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)
          || outlineControl.panel.current?.contains(event.target)) return;
        if (!editing && event.target instanceof Element && event.target.closest(".study-edit-mode")) return;
        const focused = event.currentTarget.ownerDocument.activeElement;
        outlineControl.close(!!outlineControl.panel.current?.contains(focused));
      }}>
      {background}
      {header}
      <div className={`lesson-workspace-body ${editing ? `lesson-author-workspace` : `lesson-player-body`}`}
        data-model={modelVisible} ref={bodyRef}>
        <LessonOutlinePanel control={outlineControl}>{outline}</LessonOutlinePanel>
        {beforeContent}
        <div className={`lesson-workspace-main ${editing ? `lesson-author-center` : `lesson-workspace`}`}
          data-step={hasStep} data-model={modelVisible} onScroll={onScroll}>
          {notices}
          <ModelRegion className={`lesson-model ${editing ? `lesson-scene-region` : `lesson-model-surface`}`}
            id={modelRegionId} hidden={!modelVisible} inert={!modelVisible} aria-hidden={!modelVisible}
            aria-label={editing ? undefined : t("viewer.section.label")}>
            {editing ? <div className="lesson-scene-viewport" ref={sceneHostRef}>{scene}</div> : scene}
          </ModelRegion>
          {document}
          {inspector}
        </div>
      </div>
    </WorkspaceLayout>
  </StudyWorkspaceContext>;
}

type StudyHeaderProps = {
  title: string;
  lesson: Pick<Lesson, "createdAt" | "updatedAt">;
  headingRef?: Ref<HTMLHeadingElement>;
  onBack: () => void;
  backDisabled?: boolean;
};

function StudyHeader({
  title, subtitle, lesson, headingRef, onBack, backDisabled, navigation, actions,
}: StudyHeaderProps & {
  subtitle: ReactNode;
  navigation?: ReactNode;
  actions: ReactNode;
}) {
  const { t } = useLanguage();
  const mode = useContext(StudyWorkspaceContext);
  const editing = mode === "edit";
  return <WorkspaceMenu className={`lesson-header ${editing ? `lesson-author-bar` : `lesson-player-header`}`} layout="inline"
    actionsClassName={editing ? `lesson-author-actions` : undefined}
    navigation={<>
      <button className="controls-info lesson-exit" aria-label={t("lessons.exit")} title={t("lessons.exit")} disabled={backDisabled} onClick={onBack}>
        <LineIcon name="arrow-small-left" size={18} />
        {t("lessons.exit")}
      </button>
      {navigation}
    </>}
    title={<div className={`lesson-heading ${editing ? `lesson-author-heading` : `lesson-player-heading`}`}>
      <h1 className={editing ? "app-menu-title" : undefined} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
      {subtitle}
      <LessonTimestamps lesson={lesson} />
    </div>}
    actions={actions} />;
}

function StudyEditModeSwitch({ checked, disabled, onToggle }: { checked: boolean; disabled?: boolean; onToggle: () => void }) {
  const id = useId();
  const { t } = useLanguage();
  return <SettingsSwitch id={id} className="study-edit-mode" role="switch" label={t("lessons.edit")}
    checked={checked} disabled={disabled} onChange={onToggle} />;
}

function StudyExportButton({ exporting, disabled, onExport }: { exporting: boolean; disabled?: boolean; onExport: () => void }) {
  const { t } = useLanguage();
  const label = t("lessons.export", { extension: studyFileExtension });
  return <button type="button" className="lesson-button" aria-label={label} disabled={exporting || disabled}
    aria-busy={exporting} onClick={onExport}>
    <span className="lesson-action-full">{label}</span>
    <span className="lesson-action-short">{t("lessons.exportShort")}</span>
  </button>;
}

export function StudyEditorHeader({
  language, languages, languageDisabled, onLanguageChange, dirty, saving, exporting, actionsBlocked, cloud, onSave, onExport, onStopEditing, ...header
}: StudyHeaderProps & {
  language: Language;
  languages?: readonly Language[];
  languageDisabled: boolean;
  onLanguageChange: (language: Language) => void;
  dirty: boolean;
  saving: boolean;
  exporting: boolean;
  actionsBlocked: boolean;
  cloud?: ReactNode;
  onSave: () => void;
  onExport: () => void;
  onStopEditing: () => void;
}) {
  const { t } = useLanguage();
  const saveLabel = t(dirty ? "lessons.saveLesson" : "lessons.savedShort");
  return <StudyHeader {...header}
    subtitle={<p className="lesson-writing-language" role="status">{t("lessons.writingLanguage")}: <strong lang={language}>{languageNames[language]}</strong></p>}
    navigation={<><button className="lesson-button lesson-primary" aria-label={saveLabel}
      data-saved={!dirty} disabled={!dirty || saving || actionsBlocked} aria-busy={saving} onClick={onSave}>
      <span className="lesson-action-full">{saveLabel}</span>
      <span className="lesson-action-short">{t(dirty ? "lessons.saveLessonShort" : "lessons.savedShort")}</span>
    </button>{cloud}</>}
    actions={<>
      <div className="lesson-languages" role="group" aria-label={t("lessons.writingLanguage")}>
        {(["vi", "en"] as const).map(value => {
          const label = languageNames[value];
          const enabled = !languages || languages.includes(value);
          return <button key={value} type="button" aria-pressed={language === value} disabled={!enabled || languageDisabled}
            aria-label={label} title={enabled ? label : t("lessons.languageDisabled")}
            onClick={() => onLanguageChange(value)}>{value.toUpperCase()}</button>;
        })}
      </div>
      <StudyExportButton exporting={exporting} disabled={actionsBlocked} onExport={onExport} />
      <StudyEditModeSwitch checked={true} disabled={actionsBlocked} onToggle={onStopEditing} />
    </>} />;
}

export function StudyReaderHeader({ subtitle, model, onEdit, exporting, onExport, ...header }: StudyHeaderProps & {
  subtitle: ReactNode;
  model?: { id: string; expanded: boolean; onToggle: () => void };
  onEdit: () => void;
  exporting: boolean;
  onExport: () => void;
}) {
  const { t } = useLanguage();
  const modelLabel = t(model?.expanded ? "lessons.hideModel" : "lessons.showModel");
  return <StudyHeader {...header} subtitle={subtitle} actions={<>
    {model && <button className="controls-info lesson-player-model-toggle" aria-controls={model.id} aria-expanded={model.expanded}
      aria-label={modelLabel} title={modelLabel} onClick={model.onToggle}><LineIcon name="sidebar" size={18} /></button>}
    <StudyExportButton exporting={exporting} onExport={onExport} />
    <StudyEditModeSwitch checked={false} onToggle={onEdit} />
  </>} />;
}

function LessonOutlinePanel({ control, children }: {
  control: StudyOutlineControl;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const mode = useContext(StudyWorkspaceContext);
  const name = t("lessons.outline");
  const contentId = `${control.id}-content`;
  const toggleLabel = t(control.open ? "panels.hide" : "panels.show", { name });
  return <nav className={`workspace-panel-surface lesson-outline-panel lesson-${mode === "edit" ? "author" : "reader"}-outline`}
    ref={control.panel} id={control.id} data-expanded={control.open} aria-label={name}>
    <div className="study-outline-header">
      <button type="button" className="study-outline-toggle" ref={control.trigger}
        aria-expanded={control.open} aria-controls={contentId} aria-label={toggleLabel} title={toggleLabel}
        onClick={control.toggle}>
        <LineIcon name="chevron-wide-right" size={20} />
      </button>
      {control.open && <h2 className="study-outline-heading">{name}</h2>}
    </div>
    <div className="study-outline-content">
      <div id={contentId} className="catalog-tree">{children}</div>
    </div>
  </nav>;
}

function LessonOutlineRow({ label, indicator, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  indicator?: ReactNode;
}) {
  return <button className="lesson-outline-row" {...props}>
    {indicator}
    <strong className="lesson-outline-label">{label}</strong>
  </button>;
}

export function LessonOutlineDetails({ current, disabled, onSelect }: { current: boolean; disabled?: boolean; onSelect: () => void }) {
  const { t } = useLanguage();
  const label = t("lessons.details");
  return <button type="button" className="lesson-outline-row lesson-outline-details" aria-current={current ? "true" : undefined}
    title={label} disabled={disabled} onClick={onSelect}>
    <span className="lesson-outline-label">{label}</span>
    <span className="study-outline-details-icon" aria-hidden="true">i</span>
  </button>;
}

type SectionRowOptions = {
  item?: HTMLAttributes<HTMLLIElement> & Record<`data-${string}`, string | boolean | undefined>;
  button?: ButtonHTMLAttributes<HTMLButtonElement>;
  controls?: ReactNode;
  indicator?: ReactNode;
};

export function LessonSectionList({ steps, selected, locale, onSelect, configureRow, ref, onKeyDown }: {
  steps: readonly LessonStep[];
  selected?: string;
  locale: LessonLocale;
  onSelect: (id: string, index: number) => void;
  configureRow: (step: LessonStep, index: number, title: string, current: boolean) => SectionRowOptions;
  ref?: Ref<HTMLOListElement>;
  onKeyDown?: KeyboardEventHandler<HTMLOListElement>;
}) {
  const { t } = useLanguage();
  const untitled = t("lessons.untitledSection");
  return <ol className="lesson-outline-list" ref={ref} onKeyDown={onKeyDown}>
    {steps.map((step, index) => {
      const current = step.id === selected;
      const label = lessonSectionTitle(step, locale, untitled);
      const { item, button, controls, indicator } = configureRow(step, index, label, current);
      return <li key={step.id} className="lesson-outline-item" {...item}>
        {controls}
        <LessonOutlineRow {...button} label={label} indicator={indicator} aria-current={current ? "true" : undefined}
          onClick={() => onSelect(step.id, index)} />
      </li>;
    })}
  </ol>;
}

export function LessonStepNavigation({ position, onPrevious, previousDisabled, actions }: {
  position?: { current: number; total: number };
  onPrevious?: () => void;
  previousDisabled?: boolean;
  actions: ReactNode;
}) {
  const { t } = useLanguage();
  const mode = useContext(StudyWorkspaceContext);
  return <div className={`lesson-step-navigation lesson-editor-stepbar${mode === "edit" ? "" : ` lesson-player-stepbar`}`}>
    {onPrevious && <button className="lesson-button lesson-step-previous" disabled={previousDisabled} onClick={onPrevious}>{t("lessons.previous")}</button>}
    {position && <span>{t("lessons.step", position)}</span>}
    <div className="lesson-editor-stepbar-actions">{actions}</div>
  </div>;
}

export function LessonContentPanel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={`lesson-content-panel workspace-panel-surface ${className ?? `lesson-step`}`} {...props} />;
}
