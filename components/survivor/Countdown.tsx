"use client";

import { useEffect, useState } from "react";

const URGENT_MS = 3_600_000;
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Quanto manca alla chiusura delle scelte. L'orario di partenza è quello del server
 * (`serverNow`): un telefono con l'orologio sbagliato vedrebbe una scadenza falsa.
 */
export function Countdown({ deadline, serverNow, closed, finished }: { deadline: number | null; serverNow: number; closed: boolean; finished: boolean }) {
  // Lo scarto fra server e telefono, preso quando la schermata arriva.
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setSkew(serverNow - Date.now());
  }, [serverNow]);
  useEffect(() => {
    if (closed || finished || deadline === null) return;
    const tick = () => setNow(Date.now() + skew);
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [closed, finished, deadline, skew]);

  const left = deadline === null || now === null ? null : Math.max(0, deadline - now);
  // Arrivato a zero la schermata va riletta: le scelte sono chiuse e cambia tutto.
  useEffect(() => {
    if (left !== 0) return;
    const timer = window.setTimeout(() => window.location.reload(), 2500);
    return () => window.clearTimeout(timer);
  }, [left]);

  if (finished) return null;
  if (closed || left === 0) {
    return (
      <section className="card sv-count" data-state="closed">
        <small>Scelte chiuse</small>
        <strong>Partite in corso</strong>
      </section>
    );
  }
  if (deadline === null) {
    return (
      <section className="card sv-count" data-state="manual">
        <small>Scelte aperte</small>
        <strong>Si chiudono quando lo decide l&apos;organizzatore</strong>
      </section>
    );
  }
  const seconds = left === null ? null : Math.floor(left / 1000);
  const parts = seconds === null ? null : [
    { value: pad(Math.floor(seconds / 86400)), label: "giorni" },
    { value: pad(Math.floor((seconds % 86400) / 3600)), label: "ore" },
    { value: pad(Math.floor((seconds % 3600) / 60)), label: "min" },
    { value: pad(seconds % 60), label: "sec" },
  ];
  return (
    <section className="card sv-count" data-state={left !== null && left < URGENT_MS ? "urgent" : "open"}>
      <small>Le scelte si chiudono tra</small>
      <div className="sv-count-grid" role="timer" aria-label={parts ? `${parts[0].value} giorni, ${parts[1].value} ore, ${parts[2].value} minuti` : "Conto alla rovescia"}>
        {(parts ?? [{ value: "––", label: "giorni" }, { value: "––", label: "ore" }, { value: "––", label: "min" }, { value: "––", label: "sec" }]).map((part, index) => (
          <div key={part.label} aria-hidden="true">
            {index > 0 ? <i>:</i> : null}
            <b>{part.value}</b>
            <span>{part.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
