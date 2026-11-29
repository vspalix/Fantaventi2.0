"use client";

/** Il passo indietro dalle pagine interne di una lega. */
export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return <button className="back-link" type="button" onClick={onClick}>‹ {label}</button>;
}
