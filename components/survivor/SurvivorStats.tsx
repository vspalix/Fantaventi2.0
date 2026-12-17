"use client";

import { useState } from "react";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import { reliability, type Board, type TeamRecord } from "@/lib/survivor/board";
import type { PathView } from "@/lib/survivor/views";

// La scheda Strategia dei giochi a eliminazione (Survivor e Last Man Standing), in tre blocchi:
// i propri percorsi in colonna, chi ha ancora chi e le squadre più e meno affidabili.

const players = (count: number) => (count === 1 ? "giocatore" : "giocatori");
const byLabel = (left: { label: string }, right: { label: string }) => left.label.localeCompare(right.label, "it", { numeric: true });

export function SurvivorStats({ board, paths, turn }: {
  board: Board;
  /** I percorsi di chi guarda, con le sue scelte (anche quella ancora aperta, che vede solo lui). */
  paths: PathView[];
  /** Il turno in corso; null a torneo finito. */
  turn: number | null;
}) {
  const [picked, setPicked] = useState("");
  const mine = board.insights.mine.slice().sort(byLabel);
  // Si parte dal primo percorso ancora in gioco.
  const selected = mine.find((item) => item.label === picked) ?? mine.find((item) => item.alive) ?? mine[0] ?? null;
  return (
    <div className="stack sv-stats">
      {paths.length > 0 ? <Columns paths={paths} turn={turn} selected={selected?.label ?? ""} onSelect={setPicked} /> : null}
      {board.round ? (
        <>
          <Holders board={board} path={selected} />
          <Reliability board={board} />
        </>
      ) : <section className="card stack"><h2>Strategia</h2><p className="muted">Le scelte degli altri arrivano alla prima chiusura.</p></section>}
    </div>
  );
}

/** Una colonna per percorso: dall'alto in basso, la squadra scelta turno per turno. */
function Columns({ paths, turn, selected, onSelect }: { paths: PathView[]; turn: number | null; selected: string; onSelect: (label: string) => void }) {
  const columns = paths.filter((path) => !path.excluded).sort(byLabel).map((path) => {
    const steps = new Map(path.history.map((item) => [item.turn, item]));
    if (path.pick && turn !== null && !steps.has(turn)) steps.set(turn, { turn, club: path.pick, outcome: "pending" });
    return { path, steps };
  });
  const turns = [...new Set(columns.flatMap((column) => [...column.steps.keys()]))].sort((left, right) => left - right);
  if (columns.length === 0) return null;
  const grid = { gridTemplateColumns: `28px repeat(${columns.length}, minmax(0, 1fr))` };
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>{columns.length > 1 ? "I tuoi percorsi" : "Le tue scelte"}</h3></div>
      <div className="sv-cols">
        <div className="sv-cols-row" style={grid} role="tablist" aria-label="Scegli il percorso da confrontare">
          <span />
          {columns.map(({ path }) => (
            <button key={path.id} type="button" role="tab" aria-selected={path.label === selected} aria-label={path.alive ? path.label : `${path.label}, eliminato`} data-out={!path.alive} onClick={() => onSelect(path.label)}>
              {columns.length > 1 ? path.label.replace("Percorso ", "P") : path.label}
              {path.alive ? null : <small>fuori</small>}
            </button>
          ))}
        </div>
        {turns.map((number) => (
          <div key={number} className="sv-cols-row" style={grid}>
            <small>T{number}</small>
            {columns.map(({ path, steps }) => {
              const step = steps.get(number);
              return step ? (
                <span key={path.id} data-outcome={step.outcome} data-own={path.label === selected} title={step.club.name}>
                  <SurvivorBadge teamName={step.club.name} size={22} /><b>{step.club.short}</b>
                </span>
              ) : <span key={path.id} data-empty="true">–</span>;
            })}
          </div>
        ))}
      </div>
      {turns.length === 0 ? <p className="muted">Qui compaiono le tue scelte, turno per turno.</p> : null}
    </section>
  );
}

/**
 * Per ogni squadra, quanti giocatori ancora in gioco possono sceglierla. Lo schema resta fermo:
 * cambiando percorso cambia solo quali squadre sono segnate come già usate.
 */
function Holders({ board, path }: { board: Board; path: Board["insights"]["mine"][number] | null }) {
  const total = board.usage.paths;
  if (total === 0) return null;
  const all = board.usage.teams.map((team) => ({ id: team.id, name: team.name, free: total - team.used, used: team.used }));
  // Squadre raggruppate per numero: «7» e subito dopo chi ce l'ha.
  const groups = [...new Set(all.map((row) => row.free))].sort((left, right) => right - left)
    .map((count) => ({ count, teams: all.filter((row) => row.free === count).sort((left, right) => left.name.localeCompare(right.name, "it")) }));
  const flat = all.every((row) => row.used === 0);
  // Dove sei diverso dagli altri: l'unico a poterla ancora scegliere, o l'unico a non averla più.
  const notes = path?.alive && total > 1 ? all.flatMap((row) => {
    const own = path.freeIds.includes(row.id);
    if (own && row.free === 1) return [{ id: row.id, text: `Solo tu hai ancora ${row.name}` }];
    if (!own && row.used === 1) return [{ id: row.id, text: `Solo tu non hai più ${row.name}`, rare: true }];
    return [];
  }) : [];
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>Le squadre dei giocatori</h3><small>{total} {players(total)} in gioco</small></div>
      {notes.length > 0 ? (
        <ul className="sv-notes">
          {notes.map((note) => <li key={note.id} data-rare={"rare" in note}>{note.text}</li>)}
        </ul>
      ) : null}
      {flat ? <p className="muted">Finora tutti i giocatori in gioco hanno ancora tutte le squadre.</p> : null}
      <ul className="sv-groups">
        {groups.map((group) => (
          <li key={group.count} data-none={group.count === 0}>
            <b>{group.count}</b>
            <span>
              {group.teams.map((row) => {
                const own = path ? path.freeIds.includes(row.id) : undefined;
                return (
                  <em key={row.id} data-own={own} aria-label={own === false ? `${row.name}, già usata` : undefined}>
                    <SurvivorBadge teamName={row.name} size={16} />{row.name}
                  </em>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
      <p className="muted sv-legend">Il numero dice quanti giocatori possono ancora sceglierle.</p>
      {path ? <p className="muted sv-legend"><i /> {path.label}: ancora tua <i data-used="true" /> <s>già usata</s></p> : null}
    </section>
  );
}

/** Le cinque squadre che hanno fatto passare più spesso e le cinque che hanno eliminato più spesso. */
function Reliability({ board }: { board: Board }) {
  const { best, worst } = reliability(board.favourites);
  if (best.length === 0) return null;
  return (
    <>
      <Records title="Le più affidabili" teams={best} kind="best" />
      {worst.length > 0 ? <Records title="Le meno affidabili" teams={worst} kind="worst" /> : null}
    </>
  );
}

function Records({ title, teams, kind }: { title: string; teams: TeamRecord[]; kind: "best" | "worst" }) {
  return (
    <section className="card stack">
      <div className="sv-card-head"><h3>{title}</h3><small>da inizio torneo</small></div>
      <ul className="sv-records" data-kind={kind}>
        {teams.map((team) => (
          <li key={team.id}>
            <SurvivorBadge teamName={team.name} size={28} />
            <span>
              <strong>{team.name}</strong>
              <small>scelta {team.picks} · <em data-kind="alive">vive {team.alive}</em> · <em data-kind="out">muore {team.out}</em></small>
              <i aria-hidden="true"><i style={{ width: `${team.rate}%` }} /></i>
            </span>
            <b>{team.rate}%</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
