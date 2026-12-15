"use client";

import { useState } from "react";
import { Skull } from "@/components/survivor/SurvivorBoard";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import type { Board } from "@/lib/survivor/board";

// La scheda Statistiche dei giochi a eliminazione (Survivor e Last Man Standing), in tre blocchi:
// chi ha ancora chi, il torneo turno per turno e le squadre che hanno eliminato più gente.

const TRAITORS = 3;
const players = (count: number) => (count === 1 ? "giocatore" : "giocatori");

export function SurvivorStats({ board }: { board: Board }) {
  if (!board.round) return <section className="card stack"><h2>Statistiche</h2><p className="muted">Arrivano alla prima chiusura delle scelte.</p></section>;
  return (
    <div className="stack sv-stats">
      <Holders board={board} />
      <Turns board={board} />
      <Traitors board={board} />
    </div>
  );
}

/** Per ogni squadra, quanti giocatori ancora in gioco possono sceglierla (o l'hanno già usata). E se ce l'hai tu. */
function Holders({ board }: { board: Board }) {
  const [picked, setPicked] = useState("");
  const [mode, setMode] = useState<"free" | "used">("free");
  const mine = board.insights.mine.filter((path) => path.alive).sort((left, right) => left.label.localeCompare(right.label, "it", { numeric: true }));
  const path = mine.find((item) => item.label === picked) ?? mine[0] ?? null;
  const total = board.usage.paths;
  if (total === 0) return null;
  const all = board.usage.teams.map((team) => ({ id: team.id, name: team.name, free: total - team.used, used: team.used }));
  // Squadre raggruppate per numero: «7» e subito dopo chi ce l'ha. Nelle più usate lo zero non si mostra.
  const groups = [...new Set(all.map((row) => (mode === "free" ? row.free : row.used)))]
    .filter((count) => mode === "free" || count > 0)
    .sort((left, right) => right - left)
    .map((count) => ({
      count,
      teams: all.filter((row) => (mode === "free" ? row.free : row.used) === count).sort((left, right) => left.name.localeCompare(right.name, "it")),
    }));
  const flat = all.every((row) => row.used === 0);
  // Dove sei diverso dagli altri: l'unico a poterla ancora scegliere, o l'unico a non averla più.
  const notes = path && total > 1 ? all.flatMap((row) => {
    const own = path.freeIds.includes(row.id);
    if (own && row.free === 1) return [{ id: row.id, text: `Solo tu hai ancora ${row.name}` }];
    if (!own && row.used === 1) return [{ id: row.id, text: `Solo tu non hai più ${row.name}`, rare: true }];
    return [];
  }) : [];
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>Le squadre dei giocatori</h3><small>{total} {players(total)} in gioco</small></div>
      {mine.length > 1 ? (
        <div className="sv-strip" role="tablist" aria-label="Il tuo percorso">
          {mine.map((item) => (
            <button key={item.label} type="button" role="tab" aria-selected={item === path} className="chip" data-active={item === path} onClick={() => setPicked(item.label)}>{item.label}</button>
          ))}
        </div>
      ) : null}
      {notes.length > 0 ? (
        <ul className="sv-notes">
          {notes.map((note) => <li key={note.id} data-rare={"rare" in note}>{note.text}</li>)}
        </ul>
      ) : null}
      {flat ? (
        <p className="muted">Nessuna squadra è stata ancora usata: tutti i giocatori le hanno tutte.</p>
      ) : (
        <>
          <div className="sv-strip" role="tablist" aria-label="Come ordinarle">
            <button type="button" role="tab" aria-selected={mode === "free"} className="chip" data-active={mode === "free"} onClick={() => setMode("free")}>Ancora disponibili</button>
            <button type="button" role="tab" aria-selected={mode === "used"} className="chip" data-active={mode === "used"} onClick={() => setMode("used")}>Più usate</button>
          </div>
          <ul className="sv-groups">
            {groups.map((group) => (
              <li key={group.count} data-none={mode === "free" && group.count === 0}>
                <b>{group.count}</b>
                <span>
                  {group.teams.map((row) => (
                    <em key={row.id} data-own={path ? path.freeIds.includes(row.id) : undefined}>
                      <SurvivorBadge teamName={row.name} size={16} />{row.name}
                    </em>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          {path ? <p className="muted sv-legend"><i /> ce l'hai ancora tu · il numero dice quanti giocatori {mode === "free" ? "possono ancora sceglierle" : "le hanno già usate"}</p> : null}
        </>
      )}
    </section>
  );
}

/** Dal turno più recente: quanti erano, quanti sono rimasti e quale squadra ne ha eliminati di più. */
function Turns({ board }: { board: Board }) {
  const turns = [...board.insights.turns].reverse();
  if (turns.length === 0) return null;
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>Turno per turno</h3></div>
      <ul className="sv-timeline">
        {turns.slice(0, 1).map(renderTurn)}
      </ul>
      {turns.length > 1 ? (
        <details className="sv-more">
          <summary>Turni precedenti ({turns.length - 1})</summary>
          <ul className="sv-timeline">{turns.slice(1).map(renderTurn)}</ul>
        </details>
      ) : null}
    </section>
  );
}

function renderTurn(turn: Board["insights"]["turns"][number]) {
  const field = turn.passed + turn.waiting + turn.out;
  return (
    <li key={turn.turn}>
      <p>
        <strong>Turno {turn.turn}{turn.matchday ? ` · G${turn.matchday}` : ""}</strong>
        {turn.live ? <span className="sv-live">In corso</span> : null}
      </p>
      <p>da <b>{field}</b> a <b data-kind="alive">{turn.passed + turn.waiting}</b>{turn.live ? " finora" : ""} · <span data-kind="out">{turn.out} {turn.out === 1 ? "eliminato" : "eliminati"}</span></p>
      {turn.killer ? <p className="muted">Più eliminati: <SurvivorBadge teamName={turn.killer.name} size={18} /> {[turn.killer.name, ...turn.killerTies].join(", ").replace(/, ([^,]*)$/, " e $1")} ({turn.killer.paths})</p> : null}
      {turn.noPick > 0 ? <p className="muted">Senza scelta: {turn.noPick}</p> : null}
    </li>
  );
}

/** Le squadre che da inizio torneo hanno eliminato più giocatori. */
function Traitors({ board }: { board: Board }) {
  const traitors = board.favourites.filter((team) => team.out > 0)
    .sort((left, right) => right.out - left.out || left.name.localeCompare(right.name, "it"))
    .slice(0, TRAITORS);
  if (traitors.length === 0) return null;
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>Le squadre che eliminano di più</h3><small>da inizio torneo</small></div>
      <ul className="sv-traitors">
        {traitors.map((team) => (
          <li key={team.id}>
            <SurvivorBadge teamName={team.name} size={28} />
            <span><strong>{team.name}</strong><small>scelta {team.picks === 1 ? "1 volta" : `${team.picks} volte`}</small></span>
            <b><Skull className="sv-skull" />{team.out}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
