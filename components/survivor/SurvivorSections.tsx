"use client";

import { useEffect, useState } from "react";
import { MatchDays } from "@/components/serie-a/MatchDays";
import { RoundTitle, share, Skull, STANDING, TurnBar } from "@/components/survivor/SurvivorBoard";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import { pushToast } from "@/lib/toast";
import type { Board, BoardEntry, BoardTeam, RowState } from "@/lib/survivor/board";
import { PAID_SLOTS, REFERRAL_SLOTS } from "@/lib/survivor/rules";
import type { PlayerView } from "@/lib/survivor/views";

// Le sezioni sotto la Home: Giornate, Statistiche e il campionato.

const PAGE = 60;
const STATES: { id: RowState; label: string }[] = [
  { id: "passed", label: "Passati" },
  { id: "out", label: "Fuori" },
  { id: "waiting", label: "In attesa" },
];
const ENTRY_STATE = { passed: "passa", out: "fuori", waiting: "in attesa" } as const;

export async function fetchBoard(tournamentId: string, turn: number | null) {
  const response = await fetch(`/api/survivor?tabellone=1&torneo=${encodeURIComponent(tournamentId)}${turn ? `&turno=${turn}` : ""}`);
  const data = await response.json() as { board?: Board; error?: string };
  if (!response.ok || !data.board) throw new Error(data.error || "Non riesco a leggere il turno.");
  return data.board;
}

/** Chi ha scelto quale squadra, turno per turno. */
export function SurvivorTurns({ tournamentId, latest, team, onTeam }: {
  tournamentId: string;
  /** Il tabellone del turno più recente, tenuto aggiornato dalla Home. */
  latest: Board;
  team: string;
  onTeam: (clubId: string) => void;
}) {
  const [turn, setTurn] = useState<number | null>(null);
  const [older, setOlder] = useState<Board | null>(null);
  const [state, setState] = useState<RowState | "all">("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const current = latest.round?.turn ?? null;
  const wanted = turn ?? current;

  useEffect(() => {
    if (wanted === null || wanted === current) return;
    let gone = false;
    fetchBoard(tournamentId, wanted)
      .then((board) => { if (!gone) setOlder(board); })
      .catch((error: unknown) => {
        if (!gone) pushToast("err", error instanceof Error && error.message !== "Failed to fetch" ? error.message : "Connessione assente. Riprova.");
      });
    return () => { gone = true; };
  }, [tournamentId, wanted, current]);

  const board = wanted === current ? latest : older?.round?.turn === wanted ? older : null;
  const round = board?.round ?? null;

  if (!latest.round) return <p className="muted">Le scelte degli altri si vedono dopo la chiusura.</p>;

  const shown = (round?.entries ?? []).filter((entry) =>
    (state === "all" || entry.state === state)
    && (!team || entry.clubId === team)
    && entry.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section className="card stack sv-turn">
      {latest.rounds.length > 1 ? (
        <div className="sv-strip" aria-label="Turni">
          {latest.rounds.map((item) => (
            <button key={item.turn} type="button" className="chip" data-active={item.turn === wanted} onClick={() => { setTurn(item.turn); setLimit(PAGE); onTeam(""); }}>
              Turno {item.turn}
            </button>
          ))}
        </div>
      ) : null}
      {!round ? <p className="muted">Leggo il turno…</p> : (
        <>
          <RoundTitle round={round} />
          <TurnBar round={round} />
          <div className="sv-strip">
            <button type="button" className="chip" data-active={state === "all"} onClick={() => { setState("all"); setLimit(PAGE); }}>Tutti {round.entries.length}</button>
            {STATES.filter((item) => item.id !== "waiting" || round.waiting > 0).map((item) => (
              <button key={item.id} type="button" className="chip" data-active={state === item.id} onClick={() => { setState(item.id); setLimit(PAGE); }}>
                {item.label} {round[item.id]}
              </button>
            ))}
          </div>
          <div className="sv-filters">
            <input type="search" className="sv-search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder="Cerca un nome" aria-label="Cerca un nome" />
            <select value={team} onChange={(event) => { onTeam(event.target.value); setLimit(PAGE); }} aria-label="Filtra per squadra">
              <option value="">Tutte le squadre</option>
              {[...round.teams].sort((a, b) => a.name.localeCompare(b.name, "it")).map((item) => <option key={item.id} value={item.id}>{item.name} ({item.people})</option>)}
            </select>
          </div>
          {shown.length === 0 ? <p className="muted">Nessuno con questi filtri.</p> : <Rows entries={shown.slice(0, limit)} teams={round.teams} />}
          {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({shown.length - limit})</button> : null}
        </>
      )}
    </section>
  );
}

function Rows({ entries, teams }: { entries: BoardEntry[]; teams: BoardTeam[] }) {
  const clubs = new Map(teams.map((team) => [team.id, team]));
  return (
    <ul className="sv-rows">
      {entries.map((entry) => {
        const club = entry.clubId ? clubs.get(entry.clubId) : undefined;
        return (
          <li key={entry.id} data-state={entry.state} data-mine={entry.mine}>
            <span className="sv-who">
              <strong>{entry.name}{entry.mine ? " (tu)" : ""}</strong>
              {entry.label === "Percorso 1" ? null : <small>{entry.label.replace("Percorso ", "P")}</small>}
            </span>
            <span className="sv-what">
              {club ? <><SurvivorBadge teamName={club.name} size={18} /><b>{club.short}</b></> : <b>nessuna</b>}
              <small>{entry.state === "out" ? <Skull className="sv-skull" /> : null}{entry.standing ? STANDING[entry.standing] : ENTRY_STATE[entry.state]}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const FOLD_PAGE = 20;
/** Cinque vite al massimo: tre a pagamento e due in regalo. */
const LIVES = [...PAID_SLOTS, ...REFERRAL_SLOTS].map((_, index, all) => all.length - index);

function EntrantRows({ entrants }: { entrants: Board["entrants"] }) {
  return (
    <ul className="sv-rows">
      {entrants.map((item, index) => (
        <li key={index} data-mine={item.mine}>
          <span className="sv-who"><strong>{item.name}{item.mine ? " (tu)" : ""}</strong></span>
          <span className="sv-what"><small>{item.paths === 0 ? "eliminato" : item.paths === 1 ? "1 percorso" : `${item.paths} percorsi`}</small></span>
        </li>
      ))}
    </ul>
  );
}

/** In Home: quanti giocatori hanno 5, 4… 1 percorsi vivi; l'elenco dei nomi si apre al tocco. */
export function Participants({ board }: { board: Board }) {
  const [limit, setLimit] = useState(FOLD_PAGE);
  const { entrants } = board;
  return (
    <details className="card sv-rules sv-people">
      <summary>
        Chi partecipa · {entrants.length}
        <span className="sv-lives-count">
          {LIVES.map((lives) => {
            const people = entrants.filter((item) => item.paths === lives).length;
            return (
              <span key={lives} data-empty={people === 0}>
                <small>{lives === 1 ? "1 percorso" : `${lives} percorsi`}</small>
                <b>{people}</b>
                <small>{people === 1 ? "giocatore" : "giocatori"}</small>
              </span>
            );
          })}
        </span>
      </summary>
      <div className="stack">
        {board.round ? null : <p className="muted">Le scelte degli altri si vedono dopo la chiusura.</p>}
        <EntrantRows entrants={entrants.slice(0, limit)} />
        {entrants.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({entrants.length - limit})</button> : null}
      </div>
    </details>
  );
}

export function SurvivorStats({ board }: { board: Board }) {
  const [view, setView] = useState<"bruciate" | "scelte">("bruciate");
  if (!board.round) return <section className="card stack"><h2>Statistiche</h2><p className="muted">Arrivano alla prima chiusura delle scelte.</p></section>;
  const { paths, teams } = board.usage;
  const most = Math.max(1, ...board.favourites.map((team) => team.picks));
  return (
    <section className="card stack">
      <div className="sv-switch" role="tablist" aria-label="Statistiche">
        <button type="button" role="tab" aria-selected={view === "bruciate"} onClick={() => setView("bruciate")}>Squadre bruciate</button>
        <button type="button" role="tab" aria-selected={view === "scelte"} onClick={() => setView("scelte")}>Le più scelte</button>
      </div>
      {view === "bruciate" ? (
        paths === 0 ? <p className="muted">Nessun percorso ancora in gioco.</p> : (
          <>
            <p className="muted">Tra i percorsi ancora in gioco ({paths}): quanti hanno già usato la squadra e quanti possono ancora sceglierla.</p>
            <div className="sv-stat-head" aria-hidden="true"><span>Squadra</span><span>Bruciata</span><span>Libera</span></div>
            <ul className="sv-stat">
              {teams.map((team) => {
                const burned = share(team.used, paths);
                return (
                  <li key={team.id}>
                    <SurvivorBadge teamName={team.name} size={20} />
                    <strong>{team.name}</strong>
                    <span className="sv-meter" aria-hidden="true"><i style={{ width: `${burned}%` }} /></span>
                    <b data-hot={burned >= 50}>{burned}%</b>
                    <em>{100 - burned}%</em>
                  </li>
                );
              })}
            </ul>
          </>
        )
      ) : (
        <>
          <p className="muted">Scelte fatte da tutti in tutti i turni chiusi. Il teschio conta quante sono costate l&apos;eliminazione.</p>
          <ol className="sv-rank">
            {board.favourites.map((team, index) => (
              <li key={team.id}>
                <small>{index + 1}</small>
                <SurvivorBadge teamName={team.name} size={20} />
                <strong>{team.name}</strong>
                <span className="sv-meter" aria-hidden="true"><i style={{ width: `${(team.picks / most) * 100}%` }} /></span>
                <b aria-label={`${team.picks} scelte`}>{team.picks}</b>
                <em aria-label={`${team.out} eliminazioni`}>{team.out > 0 ? <><Skull className="sv-skull" />{team.out}</> : null}</em>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

/** Le partite di campionato del torneo, giornata per giornata. */
export function SurvivorSerieA({ calendar, current, latest }: {
  calendar: PlayerView["calendar"];
  current: number | null;
  latest: Board;
}) {
  const [turn, setTurn] = useState(current ?? calendar[calendar.length - 1]?.turn ?? 0);
  const index = calendar.findIndex((item) => item.turn === turn);
  const item = calendar[index];
  if (!item) return <p className="muted">Il calendario non è ancora pronto.</p>;
  // Il turno in diretta ha i risultati riletti più di recente.
  const matches = latest.round?.turn === item.turn ? latest.round.matches : item.matches;
  return (
    <div className="stack">
      <div className="sv-days">
        <button type="button" className="ghost" aria-label="Giornata precedente" disabled={index <= 0} onClick={() => setTurn(calendar[index - 1].turn)}>‹</button>
        <select value={turn} onChange={(event) => setTurn(Number(event.target.value))} aria-label="Giornata">
          {calendar.map((one) => <option key={one.turn} value={one.turn}>{one.matchday ? `Giornata ${one.matchday}` : `Turno ${one.turn}`}</option>)}
        </select>
        <button type="button" className="ghost" aria-label="Giornata successiva" disabled={index >= calendar.length - 1} onClick={() => setTurn(calendar[index + 1].turn)}>›</button>
      </div>
      <div className="cs sv-calendar">
        <MatchDays badge={SurvivorBadge} matches={matches} />
      </div>
    </div>
  );
}
