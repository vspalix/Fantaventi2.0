"use client";

import { useState } from "react";
import { useT } from "@/components/i18n/LanguageProvider";
import { Heart, Skull } from "@/components/survivor/SurvivorBoard";
import { PathSteps } from "@/components/survivor/SurvivorSections";
import type { Board } from "@/lib/survivor/board";
import { pathName } from "@/lib/survivor/labels";
import { playersOf } from "@/lib/survivor/players";

// La scheda Giocatori: chi è dentro, chi è fuori e, toccando un nome, tutte le sue scelte finora.

const PAGE = 60;
type Filter = "all" | "alive" | "out";

export function SurvivorPlayers({ tournamentId, board }: { tournamentId: string; board: Board }) {
  const t = useT();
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
    { id: "all", label: t("Tutti", "All"), count: people.length },
    { id: "alive", label: t("In gioco", "Still in"), count: alive },
    { id: "out", label: t("Eliminati", "Out"), count: people.length - alive },
  ];

  return (
    <section className="card stack sv-turn">
      <div className="sv-board-title"><h2>{t("Giocatori", "Players")}</h2></div>
      <div className="sv-strip">
        {filters.map((item) => (
          <button key={item.id} type="button" className="chip" data-active={filter === item.id} onClick={() => { setFilter(item.id); setLimit(PAGE); }}>{item.label} {item.count}</button>
        ))}
      </div>
      <div className="sv-filters">
        <input type="search" className="sv-search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder={t("Cerca un nome", "Search for a name")} aria-label={t("Cerca un nome", "Search for a name")} />
      </div>
      <p className="muted">{t("Tocca un nome per vedere le sue scelte turno dopo turno.", "Tap a name to see their picks round by round.")}</p>
      {shown.length === 0 ? <p className="muted">{t("Nessuno con questi filtri.", "Nobody matches these filters.")}</p> : (
        <ul className="sv-people">
          {shown.slice(0, limit).map((person) => (
            <li key={person.playerId} data-mine={person.mine} data-out={person.alive === 0}>
              <button type="button" aria-expanded={open === person.playerId} onClick={() => setOpen(open === person.playerId ? "" : person.playerId)}>
                <strong>{person.name}{person.mine ? t(" (tu)", " (you)") : ""}</strong>
                <span role="img" aria-label={t(`${person.alive} su ${person.paths.length} in gioco`, `${person.alive} of ${person.paths.length} still in`)}>
                  {person.paths.map((path) => (path.alive ? <Heart key={path.id} className="sv-heart" /> : <Skull key={path.id} className="sv-skull" />))}
                </span>
              </button>
              {open === person.playerId ? (
                <div className="sv-pathbox">
                  {person.paths.map((path) => (
                    <div key={path.id}>
                      {person.paths.length > 1 ? <h3>{pathName(path.label, t)} · {path.alive ? t("in gioco", "still in") : t("eliminato", "out")}</h3> : null}
                      <PathSteps tournamentId={tournamentId} pathId={path.id} />
                    </div>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>{t("Mostra altri", "Show more")} ({shown.length - limit})</button> : null}
    </section>
  );
}
