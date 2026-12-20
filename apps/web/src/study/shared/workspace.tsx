import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEventHandler, ReactNode, Ref, UIEventHandler } from "react";
import { LineIcon } from "../../shared/ui/icons";
import { useLanguage } from "../../shared/preferences/i18n";
import type { Language } from "../../shared/preferences/i18n";
import { WorkspaceLayout, WorkspaceMenu } from "../../shared/ui/workspace-layout";
import { SettingsSwitch } from "../../shared/ui/controls";
import type { Lesson, LessonStep } from "./contract";
import type { LessonLocale } from "./locale";
import type { LessonWorkspaceMode } from "./screen";
import { studyFileExtension } from "./file-types";
import { lessonSectionTitle } from "./sections";
import { LessonTimestamps } from "./timestamps";
import "./workspace.css";

export type StudyWorkspaceVariant = "lesson" | "quiz";
const StudyWorkspaceContext = createContext<{ mode: LessonWorkspaceMode; variant: StudyWorkspaceVariant }>({ mode: "edit", variant: "lesson" });

export function useStudyOutline(variant: StudyWorkspaceVariant, mode: LessonWorkspaceMode, initiallyOpen = false) {
  const id = `${variant}-${mode === "edit" ? "author" : "reader"}-outline`;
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

  return { variant, id, open, panel, trigger, close, toggle };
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
  const { variant } = outlineControl;
  const editing = mode === "edit";
  const ModelRegion = editing ? "div" : "section";
  return <StudyWorkspaceContext value={{ mode, variant }}>
    <WorkspaceLayout className={`${variant}-workspace-shell ${editing ? `${variant}-editor study-shell` : `${variant}-player`}`}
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
      <div className={`${variant}-workspace-body ${editing ? `${variant}-author-workspace` : `${variant}-player-body`}`}
        data-model={modelVisible} ref={bodyRef}>
        <LessonOutlinePanel control={outlineControl}>{outline}</LessonOutlinePanel>
        {beforeContent}
        <div className={`${variant}-workspace-main ${editing ? `${variant}-author-center` : `${variant}-workspace`}`}
          data-step={hasStep} data-model={modelVisible} onScroll={onScroll}>
          {notices}
          <ModelRegion className={`${variant}-model ${editing ? `${variant}-scene-region` : `${variant}-model-surface`}`}
            id={modelRegionId} hidden={!modelVisible} inert={!modelVisible} aria-hidden={!modelVisible}
            aria-label={editing ? undefined : t("viewer.section.label")}>
            {editing ? <div className={`${variant}-scene-viewport`} ref={sceneHostRef}>{scene}</div> : scene}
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
  const { mode, variant } = useContext(StudyWorkspaceContext);
  const editing = mode === "edit";
  return <WorkspaceMenu className={`${variant}-header ${editing ? `${variant}-author-bar` : `${variant}-player-header`}`} layout="inline"
    actionsClassName={editing ? `${variant}-author-actions` : undefined}
    navigation={<>
      <button className={`controls-info ${variant}-exit`} aria-label={t("lessons.exit")} title={t("lessons.exit")} disabled={backDisabled} onClick={onBack}>
        <LineIcon name="arrow-small-left" size={18} />
        {t("lessons.exit")}
      </button>
      {navigation}
    </>}
    title={<div className={`${variant}-heading ${editing ? `${variant}-author-heading` : `${variant}-player-heading`}`}>
      <h1 className={editing ? "app-menu-title" : undefined} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
      {subtitle}
      <LessonTimestamps lesson={lesson} variant={variant} />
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
  const { variant } = useContext(StudyWorkspaceContext);
  const label = t("lessons.export", { extension: studyFileExtension(variant) });
  return <button type="button" className={`${variant}-button`} aria-label={label} disabled={exporting || disabled}
    aria-busy={exporting} onClick={onExport}>
    <span className={`${variant}-action-full`}>{label}</span>
    <span className={`${variant}-action-short`}>{t("lessons.exportShort")}</span>
  </button>;
}

export function StudyEditorHeader({
  language, languages, onLanguageChange, dirty, saving, exporting, actionsBlocked, onSave, onExport, onStopEditing, ...header
}: StudyHeaderProps & {
  language: Language;
  languages?: readonly Language[];
  onLanguageChange: (language: Language) => void;
  dirty: boolean;
  saving: boolean;
  exporting: boolean;
  actionsBlocked: boolean;
  onSave: () => void;
  onExport: () => void;
  onStopEditing: () => void;
}) {
  const { t } = useLanguage();
  const { variant } = useContext(StudyWorkspaceContext);
  const saveKey = variant === "quiz" ? "quiz.save" : "lessons.saveLesson";
  const saveLabel = t(dirty ? saveKey : "lessons.savedShort");
  return <StudyHeader {...header}
    subtitle={<p className={`${variant}-writing-language`} role="status">{t("lessons.writingLanguage")}: <strong lang={language}>{language === "vi" ? "Tiếng Việt" : "English"}</strong></p>}
    navigation={<button className={`${variant}-button ${variant}-primary`} aria-label={saveLabel}
      data-saved={!dirty} disabled={!dirty || saving || actionsBlocked} aria-busy={saving} onClick={onSave}>
      <span className={`${variant}-action-full`}>{saveLabel}</span>
      <span className={`${variant}-action-short`}>{t(dirty ? "lessons.saveLessonShort" : "lessons.savedShort")}</span>
    </button>}
    actions={<>
      <div className={`${variant}-languages`} role="group" aria-label={t("lessons.writingLanguage")}>
        {(["vi", "en"] as const).map(value => {
          const label = value === "vi" ? "Tiếng Việt" : "English";
          const enabled = !languages || languages.includes(value);
          return <button key={value} type="button" aria-pressed={language === value} disabled={!enabled}
            aria-label={label} title={enabled ? label : t("lessons.languageDisabled")}
            onClick={() => onLanguageChange(value)}>{value.toUpperCase()}</button>;
        })}
      </div>
      <StudyExportButton exporting={exporting} disabled={actionsBlocked} onExport={onExport} />
      <StudyEditModeSwitch checked={true} disabled={saving || actionsBlocked} onToggle={onStopEditing} />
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
  const { variant } = useContext(StudyWorkspaceContext);
  const modelLabel = t(model?.expanded ? "lessons.hideModel" : "lessons.showModel");
  return <StudyHeader {...header} subtitle={subtitle} actions={<>
    {model && <button className={`controls-info ${variant}-player-model-toggle`} aria-controls={model.id} aria-expanded={model.expanded}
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
  const { mode, variant } = useContext(StudyWorkspaceContext);
  const name = t("lessons.outline");
  const contentId = `${control.id}-content`;
  const toggleLabel = t(control.open ? "panels.hide" : "panels.show", { name });
  return <nav className={`workspace-panel-surface ${variant}-outline-panel ${variant}-${mode === "edit" ? "author" : "reader"}-outline`}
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
  const { variant } = useContext(StudyWorkspaceContext);
  return <button className={`${variant}-outline-row`} {...props}>
    {indicator}
    <strong className={`${variant}-outline-label`}>{label}</strong>
  </button>;
}

export function LessonOutlineDetails({ current, onSelect }: { current: boolean; onSelect: () => void }) {
  const { t } = useLanguage();
  const { variant } = useContext(StudyWorkspaceContext);
  const label = t("lessons.details");
  return <button type="button" className={`${variant}-outline-row ${variant}-outline-details`} aria-current={current ? "true" : undefined}
    title={label} onClick={onSelect}>
    <span className={`${variant}-outline-label`}>{label}</span>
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
  const { variant } = useContext(StudyWorkspaceContext);
  return <ol className={`${variant}-outline-list`} ref={ref} onKeyDown={onKeyDown}>
    {steps.map((step, index) => {
      const current = step.id === selected;
      const label = lessonSectionTitle(step, locale, untitled);
      const { item, button, controls, indicator } = configureRow(step, index, label, current);
      return <li key={step.id} className={`${variant}-outline-item`} {...item}>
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
  const { mode, variant } = useContext(StudyWorkspaceContext);
  return <div className={`${variant}-step-navigation ${variant}-editor-stepbar${mode === "edit" ? "" : ` ${variant}-player-stepbar`}`}>
    {onPrevious && <button className={`${variant}-button ${variant}-step-previous`} disabled={previousDisabled} onClick={onPrevious}>{t("lessons.previous")}</button>}
    {position && <span>{t("lessons.step", position)}</span>}
    <div className={`${variant}-editor-stepbar-actions`}>{actions}</div>
  </div>;
}

export function LessonContentPanel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  const { variant } = useContext(StudyWorkspaceContext);
  return <section className={`${variant}-content-panel workspace-panel-surface ${className ?? `${variant}-step`}`} {...props} />;
}
