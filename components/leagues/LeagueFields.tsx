"use client";

// Interruttore e numero con − e +: gli stessi nella creazione e nelle impostazioni di una lega.

export function Switch({ label, detail, checked, onChange }: { label: string; detail?: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="lg-switch">
      <span className="lg-choice-text">
        <strong>{label}</strong>
        {detail ? <small>{detail}</small> : null}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** Numero con i tasti − e +, ma si può anche scrivere. */
export function Stepper({ label, value, step, min, max, disabled, onChange }: {
  label: string;
  value: number;
  step: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  const clamp = (next: number) => Math.min(max ?? next, Math.max(min ?? next, next));
  return (
    <div className="lg-stepper">
      <span>{label}</span>
      <div>
        <button type="button" aria-label={`${label}: diminuisci`} disabled={disabled || (min !== undefined && value <= min)} onClick={() => onChange(clamp(value - step))}>−</button>
        <input type="number" aria-label={label} step={step} min={min} max={max} disabled={disabled} value={value} onChange={(event) => onChange(Number(event.target.value))} />
        <button type="button" aria-label={`${label}: aumenta`} disabled={disabled || (max !== undefined && value >= max)} onClick={() => onChange(clamp(value + step))}>+</button>
      </div>
    </div>
  );
}

/** Una voce di bonus o malus: la spunta dice se conta, il numero quanto vale. */
export function BonusRow({ label, enabled, value, onToggle, onChange }: {
  label: string;
  enabled: boolean;
  value: number;
  onToggle: (next: boolean) => void;
  onChange: (next: number) => void;
}) {
  return (
    <div className="lg-bonus-row">
      <input type="checkbox" aria-label={`Conta: ${label}`} checked={enabled} onChange={(event) => onToggle(event.target.checked)} />
      <Stepper label={label} step={0.5} disabled={!enabled} value={value} onChange={onChange} />
    </div>
  );
}
