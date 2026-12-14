"use client";

import { useState } from "react";
import { Skull } from "@/components/survivor/SurvivorBoard";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import type { Board } from "@/lib/survivor/board";

// La scheda Statistiche dei giochi a eliminazione (Survivor e Last Man Standing), in tre blocchi:
// chi ha ancora chi, il torneo turno per turno e le squadre che hanno eliminato più gente.

const TRAITORS = 3;
const paths = (count: number) => (count === 1 ? "percorso" : "percorsi");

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

/** Per ogni squadra, quanti percorsi ancora in gioco possono sceglierla. E se ce l'hai tu. */
function Holders({ board }: { board: Board }) {
  const [picked, setPicked] = useState("");
  const mine = board.insights.mine.filter((path) => path.alive);
  const path = mine.find((item) => item.label === picked) ?? mine[0] ?? null;
  const total = board.usage.paths;
  if (total === 0) return null;
  const rows = board.usage.teams
    .map((team) => ({ id: team.id, name: team.name, holders: total - team.used }))
    .sort((left, right) => right.holders - left.holders || left.name.localeCompare(right.name, "it"));
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>Chi ha ancora chi</h3><small>{total} {paths(total)} in gioco</small></div>
      <p className="muted">Quanti possono ancora scegliere ogni squadra.</p>
      {mine.length > 1 ? (
        <div className="sv-strip" role="tablist" aria-label="Il tuo percorso">
          {mine.map((item) => (
            <button key={item.label} type="button" role="tab" aria-selected={item === path} className="chip" data-active={item === path} onClick={() => setPicked(item.label)}>{item.label}</button>
          ))}
        </div>
      ) : null}
      <ul className="sv-holders">
        {rows.map((row) => {
          const own = path ? path.freeIds.includes(row.id) : null;
          return (
            <li key={row.id} data-none={row.holders === 0}>
              <SurvivorBadge teamName={row.name} size={22} />
              <span>
                <strong>{row.name}</strong>
                <span className="sv-meter" aria-hidden="true"><i style={{ width: `${(row.holders / total) * 100}%` }} /></span>
              </span>
              <b>{row.holders === 0 ? "nessuno" : row.holders}</b>
              {own === null ? null : <em data-own={own}>{own ? "ce l'hai" : "usata"}</em>}
            </li>
          );
        })}
      </ul>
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
        {turns.map((turn) => {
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
        })}
      </ul>
    </section>
  );
}

/** Le squadre che da inizio torneo hanno eliminato più percorsi. */
function Traitors({ board }: { board: Board }) {
  const traitors = board.favourites.filter((team) => team.out > 0)
    .sort((left, right) => right.out - left.out || left.name.localeCompare(right.name, "it"))
    .slice(0, TRAITORS);
  if (traitors.length === 0) return null;
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>Le traditrici</h3><small>da inizio torneo</small></div>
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
