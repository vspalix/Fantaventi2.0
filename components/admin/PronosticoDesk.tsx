"use client";

import { useState } from "react";
import { json, request, useSave } from "@/components/admin/save";
import { choiceLabel, choicesFor, isMarket, MARKETS, OU_LINES, type Market } from "@/lib/pronostico";
import type { AdminPronostici } from "@/lib/server/pronostico";
import { COMPETITIONS, competitionOf, type Competition } from "@/lib/survivor/competition";

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

/** Scegli il gioco, la partita e cosa indovinare. Il risultato arriva da solo. */
export function PronosticoDesk({ initial, only }: { initial: AdminPronostici; only?: Competition }) {
  const [state, setState] = useState(initial);
  const [competition, setCompetition] = useState<Competition>(only ?? "serie-a");
  const [matchId, setMatchId] = useState("");
  const [market, setMarket] = useState<Market>("1x2");
  const [line, setLine] = useState<number>(2.5);
  const [restart, setRestart] = useState(false);
  const { pending, run } = useSave();

  if (!state.ready) return <p className="banner">Prima va aggiornato il database: il giochino si accende subito dopo.</p>;

  const match = state.matches[competition].find((item) => item.id === matchId);
  const status = state.status[competition];

  async function send(body: Record<string, unknown>, done: string) {
    return run(async () => {
      setState(await request<AdminPronostici>("/api/admin/pronostico", json(body)));
      return done;
    });
  }

  async function publish() {
    if (!match) return;
    const game = COMPETITIONS[competition].name;
    const again = restart ? " Parte un nuovo gioco bonus: tornano tutti in gioco." : "";
    if (!window.confirm(`Pubblicare in ${game}: ${match.home} - ${match.away} (${MARKETS[market]})? La vedono subito tutti.${again}`)) return;
    if (await send({ action: "create", competition, matchId: match.id, market, line, restart }, "Pronostico pubblicato.")) {
      setMatchId("");
      setRestart(false);
    }
  }

  return (
    <div className="stack">
      <section className="sa-card db-panel" aria-label="Nuovo pronostico">
        <h2>Nuova partita</h2>
        {only ? null : (
        <label className="adm-field">
          <span>Per quale gioco</span>
          <select value={competition} onChange={(event) => { setCompetition(competitionOf(event.target.value)); setMatchId(""); setRestart(false); }}>
            {Object.values(COMPETITIONS).map((item) => <option key={item.competition} value={item.competition}>{item.name} ({item.league})</option>)}
          </select>
        </label>
        )}
        {status ? (
          <>
            <p>Gioco bonus n. {status.edition}: ancora in gioco <strong>{status.alive}</strong> su {status.players}.</p>
            <label className="adm-row">
              <span className="gd-teams">
                <strong>Fai partire un nuovo gioco bonus</strong>
                <small>Con questa partita tornano tutti in gioco</small>
              </span>
              <input className="adm-switch" type="checkbox" role="switch" checked={restart} onChange={(event) => setRestart(event.target.checked)} />
            </label>
          </>
        ) : null}
        <label className="adm-field">
          <span>Partita</span>
          <select value={matchId} onChange={(event) => setMatchId(event.target.value)}>
            <option value="">Scegli la partita</option>
            {[...new Set(state.matches[competition].map((item) => item.league))].map((league) => (
              <optgroup key={league} label={league}>
                {state.matches[competition].filter((item) => item.league === league).map((item) => <option key={item.id} value={item.id}>{item.home} - {item.away} · {WHEN.format(item.kickoffAt)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="adm-field">
          <span>Che pronostico</span>
          <select value={market} onChange={(event) => { if (isMarket(event.target.value)) setMarket(event.target.value); }}>
            {Object.entries(MARKETS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        {market === "ou" ? (
          <label className="adm-field">
            <span>Soglia dei gol</span>
            <select value={line} onChange={(event) => setLine(Number(event.target.value))}>
              {OU_LINES.map((value) => <option key={value} value={value}>{String(value).replace(".", ",")}</option>)}
            </select>
          </label>
        ) : null}
        <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !match} onClick={() => void publish()}>Pubblica</button>
        <small className="muted">Gioca solo chi è iscritto al torneo e ha premuto «Ho pagato», anche se poi viene eliminato. Si risponde entro la stessa scadenza della scelta della squadra (o fino al calcio d&apos;inizio, se viene prima); chi non risponde esce, e chi non c&apos;era alla prima partita aspetta il gioco bonus successivo. Il successivo si pubblica quando quello di prima è chiuso.</small>
      </section>

      {state.items.filter((item) => !only || item.competition === only).map((item) => {
        const total = Object.values(item.answers).reduce((sum, value) => sum + value, 0);
        return (
          <section className="sa-card db-panel" key={item.id} aria-label={`${item.home} - ${item.away}`}>
            <h2>{item.home} - {item.away}</h2>
            <small className="muted">
              {COMPETITIONS[item.competition].name} · bonus n. {item.edition} · {MARKETS[item.market]} · risposte fino a {WHEN.format(item.closesAt)}
              {item.current ? " · è quella a schermo" : ""}
            </small>
            <p>
              {total === 1 ? "1 risposta" : `${total} risposte`}
              {total > 0 ? ` (${choicesFor(item.market, item.line).map((choice) => `${choice.label}: ${item.answers[choice.id] ?? 0}`).join(" · ")})` : ""}
            </p>
            <p>
              {item.voided ? "Partita rinviata: non conta."
                : item.outcome ? <>Uscito <strong>{choiceLabel(item.market, item.line, item.outcome)}</strong>: indovinato da {item.answers[item.outcome] ?? 0}</>
                : "Risultato non ancora arrivato."}
            </p>
            <button
              className="sa-text-btn"
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Annullare ${item.home} - ${item.away}? Si cancellano le risposte e chi era uscito per questa partita torna in gioco.`)) void send({ action: "delete", id: item.id }, "Pronostico annullato.");
              }}
            >
              Annulla pronostico
            </button>
          </section>
        );
      })}
    </div>
  );
}
