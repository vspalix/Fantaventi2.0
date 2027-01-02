"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/i18n/LanguageProvider";

const URGENT_MS = 3_600_000;
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Quanto manca alla chiusura delle scelte. L'orario di partenza è quello del server
 * (`serverNow`): un telefono con l'orologio sbagliato vedrebbe una scadenza falsa.
 */
export function Countdown({ deadline, serverNow, closed, finished }: { deadline: number | null; serverNow: number; closed: boolean; finished: boolean }) {
  const t = useT();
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
        <small>{t("Scelte chiuse", "Picks closed")}</small>
        <strong>{t("Partite in corso", "Matches under way")}</strong>
      </section>
    );
  }
  if (deadline === null) {
    return (
      <section className="card sv-count" data-state="manual">
        <small>{t("Scelte aperte", "Picks open")}</small>
        <strong>{t("Si chiudono quando lo decide l'organizzatore", "They close when the organiser decides")}</strong>
      </section>
    );
  }
  const seconds = left === null ? null : Math.floor(left / 1000);
  const labels = [t("giorni", "days"), t("ore", "hours"), "min", "sec"];
  const values = seconds === null ? null : [Math.floor(seconds / 86400), Math.floor((seconds % 86400) / 3600), Math.floor((seconds % 3600) / 60), seconds % 60].map(pad);
  return (
    <section className="card sv-count" data-state={left !== null && left < URGENT_MS ? "urgent" : "open"}>
      <small>{t("Le scelte si chiudono tra", "Picks close in")}</small>
      <div className="sv-count-grid" role="timer" aria-label={values ? t(`${values[0]} giorni, ${values[1]} ore, ${values[2]} minuti`, `${values[0]} days, ${values[1]} hours, ${values[2]} minutes`) : t("Conto alla rovescia", "Countdown")}>
        {labels.map((label, index) => (
          <div key={label} aria-hidden="true">
            {index > 0 ? <i>:</i> : null}
            <b>{values?.[index] ?? "––"}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
