"use client";

import { useEffect, useRef, useState } from "react";
import { MatchDays } from "@/components/serie-a/MatchDays";
import { TeamBadge } from "@/components/TeamBadge";
import { pushToast } from "@/lib/toast";
import type { Board, BoardEntry, BoardTeam, RoundBoard, RowState } from "@/lib/survivor/board";

const REFRESH_MS = 60_000;
const PAGE = 40;

const STATES: { id: RowState; label: string }[] = [
  { id: "passed", label: "Passati" },
  { id: "out", label: "Eliminati" },
  { id: "waiting", label: "In attesa" },
];

const TEAM_STATE = { won: "ha vinto", lost: "eliminati", pending: "in attesa", postponed: "rinviata: passano" } as const;

const people = (count: number) => (count === 1 ? "1 persona" : `${count} persone`);

export function Skull({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M12 2c-5 0-9 3.6-9 8.4 0 2.7 1.3 4.8 3.2 6.2V20a2 2 0 0 0 2 2h1v-2.5h1.6V22h2.4v-2.5h1.6V22h1a2 2 0 0 0 2-2v-3.400c1.9-1.4 3.2-3.5 3.2-6.2C21 5.600 17 2 12 2ZM8.300 9a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600Zm7.400 0a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600ZM12 13.800l-1.4 2.700h2.800Z" />
    </svg>
  );
}

/** In alto: quanti vanno avanti e quanti sono caduti. Si contano i percorsi. */
export function SurvivorTotals({ board }: { board: Board }) {
  return (
    <div className="sv-totals">
      <div data-kind="alive">
        <strong>{board.alive}</strong>
        <small>in gioco</small>
      </div>
      <div data-kind="out">
        <Skull className="sv-skull" />
        <strong>{board.out}</strong>
        <small>{board.out === 1 ? "eliminato" : "eliminati"}</small>
      </div>
    </div>
  );
}

export function SurvivorBoard({ tournamentId, initial, onFresh }: {
  tournamentId: string;
  initial: Board;
  /** Un tabellone riletto: i totali in alto seguono. */
  onFresh: (board: Board) => void;
}) {
  const [board, setBoard] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [state, setState] = useState<RowState | "all">("all");
  const [team, setTeam] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const asked = useRef(initial.round?.turn ?? null);
  const list = useRef<HTMLDivElement>(null);

  // La schermata ricaricata (una scelta salvata, un'iscrizione) porta un tabellone nuovo.
  useEffect(() => {
    setBoard((current) => (current.round?.turn === initial.round?.turn || asked.current === null ? initial : current));
  }, [initial]);

  async function load(turn: number | null, quiet: boolean) {
    asked.current = turn;
    if (!quiet) setLoading(true);
    try {
      const response = await fetch(`/api/survivor?tabellone=1&torneo=${encodeURIComponent(tournamentId)}${turn ? `&turno=${turn}` : ""}`);
      const data = await response.json() as { board?: Board; error?: string };
      if (!response.ok || !data.board) throw new Error(data.error || "Non riesco a leggere il turno.");
      // Conta solo l'ultimo turno richiesto.
      if (asked.current !== turn) return;
      setBoard(data.board);
      onFresh(data.board);
    } catch (error) {
      if (!quiet) pushToast("err", error instanceof Error && error.message !== "Failed to fetch" ? error.message : "Connessione assente. Riprova.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }

  const live = board.round?.live ?? false;
  const turn = board.round?.turn ?? null;
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(turn, true);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, turn, tournamentId]);

  const round = board.round;
  if (!round) {
    return board.entrants.length > 0 ? (
      <section className="card stack">
        <h2>Chi partecipa</h2>
        <p className="muted">Le scelte degli altri si vedono dopo la chiusura.</p>
        <Entrants board={board} />
      </section>
    ) : null;
  }

  const filter = (next: Partial<{ state: RowState | "all"; team: string }>) => {
    if (next.state !== undefined) setState(next.state);
    if (next.team !== undefined) setTeam(next.team);
    setLimit(PAGE);
  };

  const shown = round.entries.filter((entry) =>
    (state === "all" || entry.state === state)
    && (!team || entry.clubId === team)
    && entry.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <>
    <section className="card stack sv-board" aria-busy={loading}>
      <div className="sv-board-title">
        <h2>Turno {round.turn}{round.matchday ? ` · Giornata ${round.matchday}` : ""}</h2>
        {round.live ? <span className="sv-live">In corso</span> : null}
      </div>

      {board.rounds.length > 1 ? (
        <div className="sv-chips" aria-label="Turni">
          {board.rounds.map((item) => (
            <button key={item.turn} type="button" className="chip" data-active={item.turn === round.turn} disabled={loading} onClick={() => { filter({ team: "" }); void load(item.turn, false); }}>
              Turno {item.turn}
            </button>
          ))}
        </div>
      ) : null}

      <Histogram round={round} selected={team} onPick={(id) => {
        const next = id === team ? "" : id;
        filter({ team: next, state: "all" });
        if (next) list.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      }} />

      <details className="sv-fixtures">
        <summary>Partite, orari e risultati</summary>
        <div className="cs">
          <MatchDays matches={round.matches} />
        </div>
      </details>

      <div ref={list} className="sv-detail stack">
        <h3>Chi ha scelto cosa</h3>
        <div className="sv-chips">
          <button type="button" className="chip" data-active={state === "all"} onClick={() => filter({ state: "all" })}>Tutti {round.entries.length}</button>
          {STATES.filter((item) => item.id !== "waiting" || round.waiting > 0).map((item) => (
            <button key={item.id} type="button" className="chip" data-active={state === item.id} onClick={() => filter({ state: item.id })}>
              {item.label} {round[item.id]}
            </button>
          ))}
        </div>
        <div className="sv-filters">
          <input type="search" className="sv-search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder="Cerca un partecipante" aria-label="Cerca un partecipante" />
          <select value={team} onChange={(event) => filter({ team: event.target.value })} aria-label="Filtra per squadra">
            <option value="">Tutte le squadre</option>
            {[...round.teams].sort((a, b) => a.name.localeCompare(b.name, "it")).map((item) => <option key={item.id} value={item.id}>{item.name} ({item.people})</option>)}
          </select>
        </div>

        {shown.length === 0 ? <p className="muted">Nessuno con questi filtri.</p> : <Rows entries={shown.slice(0, limit)} teams={round.teams} />}
        {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({shown.length - limit})</button> : null}
      </div>
    </section>
    {/* Al primo turno sarebbe la copia dell'istogramma. */}
    {board.rounds.length > 1 ? <Favourites board={board} /> : null}
    </>
  );
}

function Favourites({ board }: { board: Board }) {
  const [all, setAll] = useState(false);
  const most = Math.max(1, ...board.favourites.map((team) => team.picks));
  return (
    <section className="card stack">
      <h2>Le più scelte finora</h2>
      <ul className="sv-bars">
        {board.favourites.slice(0, all ? undefined : 5).map((team) => (
          <li key={team.id}>
            <div className="sv-bar">
              <span className="sv-bar-name">
                <TeamBadge teamName={team.name} size={22} />
                <strong>{team.name}</strong>
              </span>
              <span className="sv-bar-count">{team.picks === 1 ? "1 scelta" : `${team.picks} scelte`}</span>
              <span className="sv-bar-track"><i style={{ width: `${(team.picks / most) * 100}%` }} /></span>
              {team.out > 0 ? <small><Skull className="sv-skull" />{team.out === 1 ? "1 eliminazione" : `${team.out} eliminazioni`}</small> : null}
            </div>
          </li>
        ))}
      </ul>
      {board.favourites.length > 5 ? <button type="button" className="ghost" onClick={() => setAll(!all)}>{all ? "Mostra meno" : `Tutte le squadre (${board.favourites.length})`}</button> : null}
    </section>
  );
}

function Histogram({ round, selected, onPick }: { round: RoundBoard; selected: string; onPick: (clubId: string) => void }) {
  const most = Math.max(1, ...round.teams.map((team) => team.people));
  return (
    <>
      {round.teams.length === 0 ? <p className="muted">Nessuno ha scelto in questo turno.</p> : (
        <ul className="sv-bars" aria-label="Squadre scelte">
          {round.teams.map((team) => (
            <li key={team.id}>
              <button type="button" data-outcome={team.outcome} aria-pressed={selected === team.id} onClick={() => onPick(team.id)}>
                <span className="sv-bar-name">
                  <TeamBadge teamName={team.name} size={22} />
                  <strong>{team.name}</strong>
                </span>
                <span className="sv-bar-count">{people(team.people)}</span>
                <span className="sv-bar-track"><i style={{ width: `${(team.people / most) * 100}%` }} /></span>
                <small>
                  {team.outcome === "lost" ? <Skull className="sv-skull" /> : team.outcome === "won" ? "✓ " : ""}
                  {TEAM_STATE[team.outcome]}
                  {team.match ? ` · ${team.match}` : ""}
                  {team.paths !== team.people ? ` · ${team.paths} percorsi` : ""}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {round.noPick > 0 ? <p className="sv-dead">{round.noPick === 1 ? "1 percorso non ha scelto: eliminato." : `${round.noPick} percorsi non hanno scelto: eliminati.`}</p> : null}
    </>
  );
}

const ENTRY_STATE = { passed: "passa", out: "eliminato", waiting: "in attesa" } as const;

function Rows({ entries, teams }: { entries: BoardEntry[]; teams: BoardTeam[] }) {
  const names = new Map(teams.map((team) => [team.id, team.name]));
  return (
    <ul className="sv-rows">
      {entries.map((entry) => (
        <li key={entry.id} data-state={entry.state} data-mine={entry.mine}>
          <span>
            <strong>{entry.name}{entry.mine ? " (tu)" : ""}</strong>
            <small>{entry.label}</small>
          </span>
          <span>
            <b>{entry.clubId ? names.get(entry.clubId) : "Non ha scelto"}</b>
            <small>{entry.state === "out" ? <Skull className="sv-skull" /> : null}{ENTRY_STATE[entry.state]}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Entrants({ board }: { board: Board }) {
  const [limit, setLimit] = useState(PAGE);
  return (
    <>
      <ul className="sv-rows">
        {board.entrants.slice(0, limit).map((item, index) => (
          <li key={index} data-mine={item.mine}>
            <span><strong>{item.name}{item.mine ? " (tu)" : ""}</strong></span>
            <span><small>{item.paths === 1 ? "1 percorso" : `${item.paths} percorsi`}</small></span>
          </li>
        ))}
      </ul>
      {board.entrants.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({board.entrants.length - limit})</button> : null}
    </>
  );
}
