"use client";

import { useEffect, useState } from "react";
import { MatchDays } from "@/components/serie-a/MatchDays";
import { Heart, RoundTitle, share, Skull, STANDING, teamMood, teamNote, TurnBar } from "@/components/survivor/SurvivorBoard";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import { pushToast } from "@/lib/toast";
import type { Board, BoardEntry, BoardTeam, PathHistory, RowState } from "@/lib/survivor/board";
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
  const [openTeam, setOpenTeam] = useState(team);
  const current = latest.round?.turn ?? null;
  const wanted = turn ?? current;

  useEffect(() => { setOpenTeam(team); }, [team]);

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

  const searching = query.trim() !== "";
  const shown = (round?.entries ?? []).filter((entry) =>
    (state === "all" || entry.state === state)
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
          </div>
          {shown.length === 0 ? <p className="muted">Nessuno con questi filtri.</p> : searching ? (
            <>
              <Rows entries={shown.slice(0, limit)} teams={round.teams} tournamentId={tournamentId} />
              {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({shown.length - limit})</button> : null}
            </>
          ) : (
            <TeamGroups entries={shown} teams={round.teams} tournamentId={tournamentId} open={openTeam} onOpen={(id) => { setOpenTeam(id); onTeam(id); }} />
          )}
        </>
      )}
    </section>
  );
}

/** Un percorso: le scelte fatte turno dopo turno, lette al momento del tocco. */
function PathSteps({ tournamentId, pathId }: { tournamentId: string; pathId: string }) {
  const [history, setHistory] = useState<PathHistory | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    const load = (first: boolean) => fetch(`/api/survivor?torneo=${encodeURIComponent(tournamentId)}&percorso=${encodeURIComponent(pathId)}`)
      .then(async (response) => {
        const data = await response.json() as { history?: PathHistory };
        if (!response.ok || !data.history) throw new Error("no");
        if (!gone) { setHistory(data.history); setFailed(false); }
      })
      .catch(() => { if (first && !gone) setFailed(true); });
    void load(true);
    // Con il turno in corso il cammino si rilegge ogni 30 secondi, come il resto della scheda.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(false); }, 30000);
    return () => { gone = true; window.clearInterval(timer); };
  }, [tournamentId, pathId]);
  if (failed) return <p className="muted">Non riesco a leggere il percorso.</p>;
  if (!history) return <p className="muted">Leggo il percorso…</p>;
  if (history.steps.length === 0) return <p className="muted">Nessuna scelta visibile per ora.</p>;
  return (
    <ol className="sv-path">
      {history.steps.map((step) => (
        <li key={step.turn} data-state={step.state}>
          <small>Turno {step.turn}{step.matchday ? ` · G${step.matchday}` : ""}{step.state === "waiting" ? " · in corso" : ""}</small>
          <span className="sv-what">
            {step.clubId ? <><SurvivorBadge teamName={step.name} size={18} /><b>{step.short}</b></> : <b>nessuna</b>}
            {step.standing ? <small>{STANDING[step.standing]}</small> : null}
            {step.state === "out" || step.standing === "level" || step.standing === "behind" ? <Skull className="sv-skull" /> : step.state === "passed" || step.standing === "ahead" ? <Heart className="sv-heart" /> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Rows({ entries, teams, tournamentId }: { entries: BoardEntry[]; teams: BoardTeam[]; tournamentId: string }) {
  const clubs = new Map(teams.map((team) => [team.id, team]));
  const [openPath, setOpenPath] = useState("");
  return (
    <ul className="sv-rows">
      {entries.map((entry) => {
        const club = entry.clubId ? clubs.get(entry.clubId) : undefined;
        const open = openPath === entry.id;
        return (
          <li key={entry.id} data-state={entry.state} data-mine={entry.mine} data-open={open}>
            <button type="button" className="sv-rowbtn" aria-expanded={open} onClick={() => setOpenPath(open ? "" : entry.id)}>
              <span className="sv-who">
                <strong>{entry.name}{entry.mine ? " (tu)" : ""}</strong>
                {entry.label === "Percorso 1" ? null : <small>{entry.label.replace("Percorso ", "P")}</small>}
              </span>
              <span className="sv-what">
                {club ? <><SurvivorBadge teamName={club.name} size={18} /><b>{club.short}</b></> : <b>nessuna</b>}
                <small>{entry.state === "out" ? <Skull className="sv-skull" /> : entry.state === "passed" || entry.standing === "ahead" ? <Heart className="sv-heart" /> : null}{entry.standing ? STANDING[entry.standing] : ENTRY_STATE[entry.state]}</small>
              </span>
            </button>
            {open ? <div className="sv-pathbox"><PathSteps tournamentId={tournamentId} pathId={entry.id} /></div> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Le scelte raggruppate per squadra: quanti l'hanno scelta e come sta andando; al tocco si aprono i nomi. */
function TeamGroups({ entries, teams, tournamentId, open, onOpen }: {
  entries: BoardEntry[];
  teams: BoardTeam[];
  tournamentId: string;
  open: string;
  onOpen: (clubId: string) => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  const counts = new Map<string, BoardEntry[]>();
  for (const entry of entries) counts.set(entry.clubId ?? "", [...(counts.get(entry.clubId ?? "") ?? []), entry]);
  const groups = teams.filter((team) => counts.has(team.id)).sort((left, right) => counts.get(right.id)!.length - counts.get(left.id)!.length || left.name.localeCompare(right.name, "it"));
  const most = Math.max(1, ...groups.map((team) => counts.get(team.id)!.length));
  const none = counts.get("") ?? [];
  return (
    <ul className="sv-teams sv-grouped" aria-label="Squadre scelte e quante persone">
      {groups.map((team) => {
        const list = counts.get(team.id)!;
        const mood = teamMood(team);
        return (
          <li key={team.id}>
            <button type="button" data-outcome={team.outcome} data-standing={team.playing?.standing} aria-expanded={open === team.id} onClick={() => { setLimit(PAGE); onOpen(open === team.id ? "" : team.id); }}>
              <i style={{ width: `${(list.length / most) * 100}%` }} aria-hidden="true" />
              <SurvivorBadge teamName={team.name} size={22} />
              <span>
                <strong>{team.name}</strong>
                <small>{mood === "skull" ? <Skull className="sv-skull" /> : mood === "heart" ? <Heart className="sv-heart" /> : null}{teamNote(team)}</small>
              </span>
              <b>{list.length}<small>{list.length === 1 ? "percorso" : "percorsi"}</small></b>
            </button>
            {open === team.id ? (
              <div className="sv-group">
                <Rows entries={list.slice(0, limit)} teams={teams} tournamentId={tournamentId} />
                {list.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>Mostra altri ({list.length - limit})</button> : null}
              </div>
            ) : null}
          </li>
        );
      })}
      {none.length > 0 ? (
        <li>
          <button type="button" data-outcome="lost" aria-expanded={open === "nessuna"} onClick={() => { setLimit(PAGE); onOpen(open === "nessuna" ? "" : "nessuna"); }}>
            <i style={{ width: `${(none.length / most) * 100}%` }} aria-hidden="true" />
            <Skull className="sv-skull" />
            <span><strong>Non hanno scelto</strong><small>eliminati</small></span>
            <b>{none.length}<small>{none.length === 1 ? "percorso" : "percorsi"}</small></b>
          </button>
          {open === "nessuna" ? <div className="sv-group"><Rows entries={none.slice(0, limit)} teams={teams} tournamentId={tournamentId} /></div> : null}
        </li>
      ) : null}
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
