export function SettingsOptions<T extends string | number>({ id, label, title, value, options, buttons, disabled, onChange }: {
  id: string; label: string; title?: string; value: T; options: readonly (readonly [T, string])[];
  buttons: boolean; disabled?: boolean; onChange: (value: T) => void;
}) {
  return <div className={`settings-row${buttons ? " graphics-options-row" : ""}`}>
    {buttons ? <span id={`${id}-label`} className="graphics-options-label" title={title}>{label}</span>
      : <label htmlFor={id} title={title}>{label}</label>}
    {buttons ? <div className="graphics-options" role="group" aria-labelledby={`${id}-label`}>
      {options.map(([option, text]) => <button key={option} type="button" className="settings-option"
        data-value={option} aria-pressed={value === option} disabled={disabled}
        onClick={() => { if (option !== value) onChange(option); }}>{text}</button>)}
    </div> : <select id={id} className="settings-select" value={value} disabled={disabled} onChange={event => {
      const selected = options.find(([option]) => String(option) === event.currentTarget.value);
      if (selected) onChange(selected[0]);
    }}>{options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select>}
  </div>;
}

export function SettingsSwitch({ id, label, checked, disabled, onChange }: {
  id: string; label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return <div className="settings-row">
    <label htmlFor={id}>{label}</label>
    <span className="settings-switch-control">
      <input id={id} className="settings-switch" type="checkbox" checked={checked} disabled={disabled}
        onChange={event => onChange(event.currentTarget.checked)} />
      <span className="camera-mode-switch" aria-hidden="true" />
    </span>
  </div>;
}
