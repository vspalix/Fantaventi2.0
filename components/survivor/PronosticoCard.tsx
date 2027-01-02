"use client";

import { useState } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { deadlineText } from "@/lib/i18n/dates";
import { requestErrorText } from "@/lib/request-error";
import { formatNumber } from "@/lib/format-points";
import { choiceLabel, choicesFor, questionFor } from "@/lib/pronostico";
import type { PronosticoScreen } from "@/lib/server/pronostico";
import { COMPETITIONS } from "@/lib/survivor/competition";
import { pushToast } from "@/lib/toast";

/** Il gioco bonus: lo stato sta in chi lo mostra, così resta anche cambiando scheda. */
export function PronosticoCard({ item, onChange }: { item: PronosticoScreen; onChange: (next: PronosticoScreen) => void }) {
  const { language, t } = useLanguage();
  const label = (choice: string) => choiceLabel(item.market, item.line, choice, language);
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
      if (!response.ok || !data.pronostico) throw new Error(data.error || t("Operazione non riuscita.", "That didn't work. Please try again."));
      onChange(data.pronostico);
      pushToast("ok", `${t("Risposta salvata", "Answer saved")}: ${label(choice)}`);
    } catch (error) {
      pushToast("err", requestErrorText(error, language));
    } finally {
      setPending(null);
    }
  }

  /** «3 su 12»; finché non ha risposto nessuno solo «0». */
  const standing = item.players > 0 ? `${formatNumber(item.alive)} ${t("su", "of")} ${formatNumber(item.players)}` : formatNumber(item.alive);

  const head = (
    <div className="sv-guess-head">
      <h2>{item.member ? <b>{t("GRATIS", "FREE")}</b> : null}{t("Gioco bonus", "Bonus game")}</h2>
      <span aria-label={t(`${standing} ancora in gioco nel gioco bonus`, `${standing} still in the bonus game`)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.5a3 3 0 0 1 0 5.5M18 14.5c1.8.8 3 2.8 3 5.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {standing} {t("in gioco", "still in")}
      </span>
    </div>
  );

  /** Il bollino in evidenza: dentro o fuori. Appena si tocca una risposta si è già dentro. */
  const badge = item.eliminated
    ? <p className="sv-guess-state" data-state="out"><span aria-hidden="true">✕</span>{t("Sei stato eliminato", "You're out")}</p>
    : item.playing || pending ? <p className="sv-guess-state" data-state="in"><span aria-hidden="true">✓</span>{t("Sei in gioco", "You're in")}</p> : null;

  /** A risposte chiuse: quanti hanno scelto ogni risposta. */
  const counts = item.counts;
  const tally = counts ? (
    <ul className="sv-guess-tally" aria-label={t(`Come hanno risposto su ${item.home} - ${item.away}`, `How people answered on ${item.home} - ${item.away}`)}>
      {choicesFor(item.market, item.line, language).map((choice) => (
        <li key={choice.id}><span>{choice.label}</span><b>{formatNumber(counts[choice.id] ?? 0)}</b></li>
      ))}
    </ul>
  ) : null;

  // Chi non partecipa al torneo vede la partita, ma non può rispondere.
  if (!item.member) {
    return (
      <section className="card stack sv-guess" aria-label={t("Gioco bonus", "Bonus game")}>
        {head}
        <p className="sv-guess-match">{item.home} - {item.away}</p>
        {tally}
        <p className="muted">{t(`È per chi partecipa a ${COMPETITIONS[item.competition].name}: iscriviti e premi «Ho pagato» per giocare, senza costi in più.`, `It's for people playing ${COMPETITIONS[item.competition].name}: join and tap “I've paid” to play, at no extra cost.`)}</p>
      </section>
    );
  }

  if (item.late) {
    return (
      <section className="card stack sv-guess" aria-label={t("Gioco bonus", "Bonus game")}>
        {head}
        <p className="muted">{t("Il gioco bonus è già iniziato. Entri quando parte il prossimo.", "The bonus game has already started. You can join when the next one begins.")}</p>
        {tally ? <><p className="sv-guess-match">{item.home} - {item.away}</p>{tally}</> : null}
      </section>
    );
  }

  const out = item.eliminated;
  if (out) {
    return (
      <section className="card stack sv-guess" aria-label={t("Gioco bonus", "Bonus game")}>
        {head}
        {badge}
        <p className="muted">
          {out.home} - {out.away}: {out.mine === null
            ? t("non hai risposto in tempo.", "you didn't answer in time.")
            : t(
              `avevi detto ${choiceLabel(out.market, out.line, out.mine)}, è uscito ${choiceLabel(out.market, out.line, out.outcome ?? "")}.`,
              `you said “${choiceLabel(out.market, out.line, out.mine, "en")}”, the result was “${choiceLabel(out.market, out.line, out.outcome ?? "", "en")}”.`,
            )}
        </p>
        <p className="muted">{t("Torni in gioco quando parte il prossimo gioco bonus.", "You're back in when the next bonus game begins.")}</p>
        {tally ? <><p className="sv-guess-match">{item.home} - {item.away}</p>{tally}</> : null}
      </section>
    );
  }

  return (
    <section className="card stack sv-guess" data-live="true" aria-label={t("Gioco bonus", "Bonus game")}>
      {head}
      {badge}
      <p className="sv-guess-match">{item.home} - {item.away}</p>
      <p className="sv-guess-ask">
        {questionFor(item.market, item.line, language)}{item.open ? <small>{t("Gratis · rispondi entro", "Free · answer by")} {deadlineText(language, item.closesAt)}</small> : null}
      </p>
      <div className="sv-guess-choices">
        {choicesFor(item.market, item.line, language).map((choice) => (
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
        <p className="muted">{t("Partita rinviata: non conta. Aspetta il prossimo.", "Match postponed: it doesn't count. Wait for the next one.")}</p>
      ) : item.outcome ? (
        <p className="sv-guess-end" data-right="true">
          {item.mine ? t("Hai indovinato! Aspetta il prossimo.", "You got it right! Wait for the next one.") : t(`È uscito ${label(item.outcome)}. Aspetta il prossimo.`, `The result was “${label(item.outcome)}”. Wait for the next one.`)}
        </p>
      ) : !item.open ? (
        <p className="muted">{item.mine ? t("Risposta registrata. L'esito arriva dopo il fischio finale.", "Answer saved. The result comes after the final whistle.") : t("Tempo scaduto. Aspetta il prossimo.", "Time's up. Wait for the next one.")}</p>
      ) : (
        <p className="muted">{item.right > 0 ? `${t("Indovinati di fila", "Correct in a row")}: ${item.right}. ` : ""}{t("Se sbagli o salti un turno esci dal gioco bonus.", "One wrong answer or a missed round and you're out of the bonus game.")}</p>
      )}
    </section>
  );
}
