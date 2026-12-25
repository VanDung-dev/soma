import { useEffect, useId, useRef } from "react";

export function ViewerRangeControl({ id, className, label, legend = label, description, value, disabled, detents, onChange }: {
  id?: string;
  className?: string;
  label: string;
  legend?: string;
  description?: string;
  value?: number;
  disabled: boolean;
  detents?: readonly number[];
  onChange: (value: number) => void;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const dragging = useRef(false);
  useEffect(() => {
    if (!detents) return;
    const stop = () => { dragging.current = false; };
    window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop); window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); window.removeEventListener("blur", stop);
    };
  }, [detents]);
  return <fieldset className={className ? `${className} explode-control` : "explode-control"} disabled={disabled}>
    <legend className="sr-only">{legend}</legend>
    <div className="explode-label"><span><label htmlFor={inputId}>{label}</label>
      {description && <small>{description}</small>}</span><output htmlFor={inputId}>{value === undefined ? "—" : `${value}%`}</output></div>
    <input id={inputId} type="range" min="0" max="100" step="1" value={value ?? 0} disabled={disabled}
      list={detents ? `${inputId}-stages` : undefined} aria-valuetext={value === undefined ? undefined : `${value}%`}
      // Native range thumbs own their mouse capture, including Safari's shadow thumb.
      onPointerDown={() => { dragging.current = true; }} onKeyDown={() => { dragging.current = false; }}
      onChange={event => {
        const amount = event.currentTarget.valueAsNumber;
        const detent = dragging.current ? detents?.find(mark => Math.abs(mark - amount) <= 2) : undefined;
        onChange(detent ?? amount);
      }} />
    {detents && <datalist id={`${inputId}-stages`}>{detents.map(mark => <option key={mark} value={mark} />)}</datalist>}
  </fieldset>;
}
