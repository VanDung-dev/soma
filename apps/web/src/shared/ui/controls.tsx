import type { ReactNode } from "react";

export function SettingsRow({ label, labelId, htmlFor, title, className, hideLabel, children }: {
  label: ReactNode; labelId?: string; htmlFor?: string; title?: string; className?: string; hideLabel?: boolean; children: ReactNode;
}) {
  return <div className={className ? `settings-row ${className}` : "settings-row"}>
    {!hideLabel && (htmlFor ? <label id={labelId} htmlFor={htmlFor} title={title}>{label}</label>
      : <span id={labelId} className="graphics-options-label" title={title}>{label}</span>)}
    {children}
  </div>;
}

export function SettingsOptions<T extends string | number>({ id, label, labelId = `${id}-label`, title, value, options, buttons, buttonClassName, disabled, hideLabel, onChange }: {
  id: string; label: string; labelId?: string; title?: string; value: T;
  options: readonly (readonly [value: T, text: string, language?: string])[];
  buttons: boolean; buttonClassName?: string; disabled?: boolean; hideLabel?: boolean; onChange: (value: T) => void;
}) {
  const buttonClass = buttonClassName ? `settings-option ${buttonClassName}` : "settings-option";
  return <SettingsRow label={label} labelId={buttons ? labelId : undefined} htmlFor={buttons ? undefined : id}
    title={title} className={buttons ? "graphics-options-row" : undefined} hideLabel={buttons && hideLabel}>
    {buttons ? <div className="graphics-options" role="group" aria-labelledby={hideLabel ? undefined : labelId} aria-label={hideLabel ? label : undefined}>
      {options.map(([option, text, language]) => <button key={option} type="button" className={buttonClass}
        data-value={option} lang={language} aria-pressed={value === option} disabled={disabled}
        onClick={() => { if (option !== value) onChange(option); }}>{text}</button>)}
    </div> : <select id={id} className="settings-select" value={value} disabled={disabled} onChange={event => {
      const selected = options.find(([option]) => String(option) === event.currentTarget.value);
      if (selected) onChange(selected[0]);
    }}>{options.map(([option, text, language]) => <option key={option} value={option} lang={language}>{text}</option>)}</select>}
  </SettingsRow>;
}

export function SettingsSwitch({ id, label, checked, disabled, className, role, onChange }: {
  id: string; label: string; checked: boolean; disabled?: boolean; className?: string; role?: "switch"; onChange: (checked: boolean) => void;
}) {
  return <SettingsRow label={label} htmlFor={id} className={className}>
    <span className="settings-switch-control">
      <input id={id} className="settings-switch" type="checkbox" role={role} checked={checked} disabled={disabled}
        onChange={event => onChange(event.currentTarget.checked)} />
      <span className="camera-mode-switch" aria-hidden="true" />
    </span>
  </SettingsRow>;
}
