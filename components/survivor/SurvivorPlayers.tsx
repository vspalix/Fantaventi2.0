"use client";

import { useState } from "react";
import { Heart, Skull } from "@/components/survivor/SurvivorBoard";
import { PathSteps } from "@/components/survivor/SurvivorSections";
import type { Board } from "@/lib/survivor/board";
import { playersOf } from "@/lib/survivor/players";

// La scheda Giocatori: chi è dentro, chi è fuori e, toccando un nome, tutte le sue scelte finora.

const PAGE = 60;
type Filter = "all" | "alive" | "out";

export function SurvivorPlayers({ tournamentId, board }: { tournamentId: string; board: Board }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState("");
  const people = playersOf(board.roster);
  const alive = people.filter((person) => person.alive > 0).length;
  const shown = people.filter((person) =>
    (filter === "all" || (filter === "alive") === (person.alive > 0))
    && person.name.toLowerCase().includes(query.trim().toLowerCase()));
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "Tutti", count: people.length },
    { id: "alive", label: "In gioco", count: alive },
    { id: "out", label: "Eliminati", count: people.length - alive },
  ];

  return (
    <section className="card stack sv-turn">
      <div className="sv-board-title"><h2>Giocatori</h2></div>
      <div className="sv-strip">
        {filters.map((item) => (
          <button key={item.id} type="button" className="chip" data-active={filter === item.id} onClick={() => { setFilter(item.id); setLimit(PAGE); }}>{item.label} {item.count}</button>
        ))}
      </div>
      <div className="sv-filters">
        <input type="search" className="sv-search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder="Cerca un nome" aria-label="Cerca un nome" />
      </div>
      <p className="muted">Tocca un nome per vedere le sue scelte turno dopo turno.</p>
      {shown.length === 0 ? <p className="muted">Nessuno con questi filtri.</p> : (
        <ul className="sv-people">
          {shown.slice(0, limit).map((person) => (
            <li key={person.playerId} data-mine={person.mine} data-out={person.alive === 0}>
              <button type="button" aria-expanded={open === person.playerId} onClick={() => setOpen(open === person.playerId ? "" : person.playerId)}>
                <strong>{person.name}{person.mine ? " (tu)" : ""}</strong>
                <span role="img" aria-label={`${person.alive} su ${person.paths.length} in gioco`}>
                  {person.paths.map((path) => (path.alive ? <Heart key={path.id} className="sv-heart" /> : <Skull key={path.id} className="sv-skull" />))}
                </span>
              </button>
              {open === person.playerId ? (
                <div className="sv-pathbox">
                  {person.paths.map((path) => (
                    <div key={path.id}>
                      {person.paths.length > 1 ? <h3>{path.label} · {path.alive ? "in gioco" : "eliminato"}</h3> : null}
                      <PathSteps tournamentId={tournamentId} pathId={path.id} />
                    </div>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({shown.length - limit})</button> : null}
    </section>
  );
}
