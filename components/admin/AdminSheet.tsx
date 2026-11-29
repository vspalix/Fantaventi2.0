"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Un riquadro che sale dal basso. Con modifiche non salvate chiede conferma prima di chiudere. */
export function AdminSheet({ title, subtitle, dirty = false, onClose, children }: {
  title: string;
  subtitle?: string;
  dirty?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const close = useRef(() => undefined as void);
  close.current = () => {
    if (!dirty || window.confirm("Chiudere senza salvare?")) onClose();
  };
  useEffect(() => {
    sheet.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="adl-dim" onClick={() => close.current()}>
      <div className="adl-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={sheet} onClick={(event) => event.stopPropagation()}>
        <div className="adl-sheet-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p className="sa-muted">{subtitle}</p> : null}
          </div>
          <button className="sa-text-btn" type="button" onClick={() => close.current()}>Chiudi</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Interruttore compatto: l'etichetta per chi usa un lettore di schermo è obbligatoria. */
export function Switch({ checked, label, disabled = false, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <input className="adm-switch" type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
  );
}
