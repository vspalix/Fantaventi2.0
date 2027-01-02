"use client";

import { useState } from "react";
import { requestErrorText } from "@/lib/request-error";
import { formatNumber } from "@/lib/format-points";
import { choiceLabel, choicesFor, questionFor } from "@/lib/pronostico";
import type { PronosticoScreen } from "@/lib/server/pronostico";
import { COMPETITIONS } from "@/lib/survivor/competition";
import { pushToast } from "@/lib/toast";

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

/** Il gioco bonus: lo stato sta in chi lo mostra, così resta anche cambiando scheda. */
export function PronosticoCard({ item, onChange }: { item: PronosticoScreen; onChange: (next: PronosticoScreen) => void }) {
  /** La risposta appena toccata si vede subito, mentre si salva. */
  const [pending, setPending] = useState<string | null>(null);
  const chosen = pending ?? item.mine;

  async function choose(choice: string) {
    if (pending || choice === item.mine) return;
    setPending(choice);
    try {
      const response = await fetch("/api/pronostico", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, choice }),
      });
      const data = await response.json() as { pronostico?: PronosticoScreen | null; error?: string };
      if (!response.ok || !data.pronostico) throw new Error(data.error || "Operazione non riuscita.");
      onChange(data.pronostico);
      pushToast("ok", `Risposta salvata: ${choiceLabel(item.market, item.line, choice)}`);
    } catch (error) {
      pushToast("err", requestErrorText(error));
    } finally {
      setPending(null);
    }
  }

  /** «3 su 12»; finché non ha risposto nessuno solo «0». */
  const standing = item.players > 0 ? `${formatNumber(item.alive)} su ${formatNumber(item.players)}` : formatNumber(item.alive);

  const head = (
    <div className="sv-guess-head">
      <h2>{item.member ? <b>GRATIS</b> : null}Gioco bonus</h2>
      <span aria-label={`${standing} ancora in gioco nel gioco bonus`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.5a3 3 0 0 1 0 5.5M18 14.5c1.8.8 3 2.8 3 5.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {standing} in gioco
      </span>
    </div>
  );

  /** Il bollino in evidenza: dentro o fuori. Appena si tocca una risposta si è già dentro. */
  const badge = item.eliminated
    ? <p className="sv-guess-state" data-state="out"><span aria-hidden="true">✕</span>Sei stato eliminato</p>
    : item.playing || pending ? <p className="sv-guess-state" data-state="in"><span aria-hidden="true">✓</span>Sei in gioco</p> : null;

  /** A risposte chiuse: quanti hanno scelto ogni risposta. */
  const counts = item.counts;
  const tally = counts ? (
    <ul className="sv-guess-tally" aria-label={`Come hanno risposto su ${item.home} - ${item.away}`}>
      {choicesFor(item.market, item.line).map((choice) => (
        <li key={choice.id}><span>{choice.label}</span><b>{formatNumber(counts[choice.id] ?? 0)}</b></li>
      ))}
    </ul>
  ) : null;

  // Chi non partecipa al torneo vede la partita, ma non può rispondere.
  if (!item.member) {
    return (
      <section className="card stack sv-guess" aria-label="Gioco bonus">
        {head}
        <p className="sv-guess-match">{item.home} - {item.away}</p>
        {tally}
        <p className="muted">È per chi partecipa a {COMPETITIONS[item.competition].name}: iscriviti e premi «Ho pagato» per giocare, senza costi in più.</p>
      </section>
    );
  }

  if (item.late) {
    return (
      <section className="card stack sv-guess" aria-label="Gioco bonus">
        {head}
        <p className="muted">Il gioco bonus è già iniziato. Entri quando parte il prossimo.</p>
        {tally ? <><p className="sv-guess-match">{item.home} - {item.away}</p>{tally}</> : null}
      </section>
    );
  }

  const out = item.eliminated;
  if (out) {
    return (
      <section className="card stack sv-guess" aria-label="Gioco bonus">
        {head}
        {badge}
        <p className="muted">
          {out.home} - {out.away}: {out.mine === null
            ? "non hai risposto in tempo."
            : `avevi detto ${choiceLabel(out.market, out.line, out.mine)}, è uscito ${choiceLabel(out.market, out.line, out.outcome ?? "")}.`}
        </p>
        <p className="muted">Torni in gioco quando parte il prossimo gioco bonus.</p>
        {tally ? <><p className="sv-guess-match">{item.home} - {item.away}</p>{tally}</> : null}
      </section>
    );
  }

  return (
    <section className="card stack sv-guess" data-live="true" aria-label="Gioco bonus">
      {head}
      {badge}
      <p className="sv-guess-match">{item.home} - {item.away}</p>
      <p className="sv-guess-ask">
        {questionFor(item.market, item.line)}{item.open ? <small>Gratis · rispondi entro {WHEN.format(item.closesAt)}</small> : null}
      </p>
      <div className="sv-guess-choices">
        {choicesFor(item.market, item.line).map((choice) => (
          <button
            key={choice.id}
            type="button"
            aria-pressed={chosen === choice.id}
            data-result={item.outcome === choice.id}
            disabled={!item.open || pending !== null}
            onClick={() => void choose(choice.id)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      {tally}
      {item.voided ? (
        <p className="muted">Partita rinviata: non conta. Aspetta il prossimo.</p>
      ) : item.outcome ? (
        <p className="sv-guess-end" data-right="true">
          {item.mine ? "Hai indovinato! Aspetta il prossimo." : `È uscito ${choiceLabel(item.market, item.line, item.outcome)}. Aspetta il prossimo.`}
        </p>
      ) : !item.open ? (
        <p className="muted">{item.mine ? "Risposta registrata. L'esito arriva dopo il fischio finale." : "Tempo scaduto. Aspetta il prossimo."}</p>
      ) : (
        <p className="muted">{item.right > 0 ? `Indovinati di fila: ${item.right}. ` : ""}Se sbagli o salti un turno esci dal gioco bonus.</p>
      )}
    </section>
  );
}
