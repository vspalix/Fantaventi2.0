"use client";

import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import type { Board, BoardTeam, RoundBoard } from "@/lib/survivor/board";

// I pezzi della Home: quanti sono ancora vivi e le scelte del turno, in poco spazio.

export const STANDING = { ahead: "sta vincendo", level: "sta pareggiando", behind: "sta perdendo" } as const;
const TEAM_STATE = { won: "ha vinto", lost: "eliminati", pending: "in attesa", postponed: "rinviata: passano" } as const;

export const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

export function Skull({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M12 2c-5 0-9 3.6-9 8.4 0 2.7 1.3 4.8 3.2 6.2V20a2 2 0 0 0 2 2h1v-2.5h1.6V22h2.4v-2.5h1.6V22h1a2 2 0 0 0 2-2v-3.400c1.9-1.4 3.2-3.5 3.2-6.2C21 5.600 17 2 12 2ZM8.300 9a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600Zm7.400 0a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600ZM12 13.800l-1.4 2.700h2.800Z" />
    </svg>
  );
}

export function Person({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-3.300 2.900-5.500 6.500-5.500s6.500 2.200 6.500 5.500M16 4.300a3.500 3.500 0 0 1 0 6.400M18 14.800c2 .7 3.500 2.400 3.500 5.200" />
    </svg>
  );
}

export function Heart({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" d="M12 21s-8.500-5.200-8.500-11.200A4.800 4.800 0 0 1 12 7.200a4.800 4.800 0 0 1 8.500 2.600C20.500 15.800 12 21 12 21Z" />
    </svg>
  );
}

function Who({ person }: { person: { name: string; label: string; mine: boolean } }) {
  return <strong>{person.name}{person.mine ? " (tu)" : ""}{person.label ? <small> {person.label}</small> : null}</strong>;
}

/**
 * Quanti percorsi sono ancora vivi e quanti caduti, con la barra che si svuota.
 * Si apre: da una parte chi è in gioco, dall'altra chi è fuori con la partita che l'ha eliminato.
 */
export function SurvivorTotals({ board }: { board: Board }) {
  const total = board.alive + board.out;
  const { alive, out } = board.roster;
  return (
    <details className="card sv-life sv-roster">
      <summary>
        <div className="sv-life-numbers">
          <p data-kind="players" aria-label="Account che partecipano"><Person className="sv-person" /><strong>{board.players}</strong> <small>{board.players === 1 ? "account" : "account"}</small></p>
          <p data-kind="alive"><Heart className="sv-heart-big" /><strong>{board.alive}</strong> <small>vivi</small></p>
          <p data-kind="out"><Skull className="sv-skull" /><strong>{board.out}</strong> <small>{board.out === 1 ? "morto" : "morti"}</small></p>
        </div>
        {total > 0 ? (
          <>
            <div className="sv-split" aria-hidden="true">
              <i data-kind="alive" style={{ width: `${(board.alive / total) * 100}%` }} />
            </div>
            <small className="sv-life-note">{board.out === 0 ? "Tutti ancora vivi" : `Resiste il ${share(board.alive, total)}%`}</small>
          </>
        ) : null}
        <span className="sv-roster-hint">Tocca per vedere chi è dentro e chi è fuori <i aria-hidden="true" /></span>
      </summary>
      <div className="sv-roster-cols">
        <section aria-label="In gioco">
          <h3 data-kind="alive">In gioco ({alive.length})</h3>
          {alive.length === 0 ? <p className="muted">Nessuno.</p> : (
            <ul className="sv-chips">
              {alive.map((person) => <li key={person.id} data-mine={person.mine}><Who person={person} /></li>)}
            </ul>
          )}
        </section>
        <section aria-label="Eliminati">
          <h3 data-kind="out">Eliminati ({out.length})</h3>
          {out.length === 0 ? <p className="muted">Nessuno.</p> : (
            <ul>
              {out.map((person) => (
                <li key={person.id} data-mine={person.mine}>
                  <Who person={person} />
                  <small>
                    {person.turn ? `Turno ${person.turn}${person.matchday ? ` · G${person.matchday}` : ""} · ` : ""}
                    {person.club ? `${person.club}${person.match ? ` (${person.match})` : ""}` : "non ha scelto"}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </details>
  );
}

/** Com'è messo il turno: passati, in attesa, fuori. */
export function TurnBar({ round }: { round: RoundBoard }) {
  const total = round.passed + round.waiting + round.out;
  if (total === 0) return null;
  const playing = round.playingAhead + round.playingBehind;
  const parts = [
    { kind: "passed", value: round.passed, label: "passati" },
    { kind: "waiting", value: round.waiting, label: "in attesa" },
    { kind: "out", value: round.out, label: "fuori" },
  ].filter((part) => part.value > 0);
  return (
    <div className="sv-turnbar">
      <div className="sv-split" aria-hidden="true">
        {parts.map((part) => <i key={part.kind} data-kind={part.kind} style={{ width: `${(part.value / total) * 100}%` }} />)}
      </div>
      <p>{parts.map((part) => <span key={part.kind} data-kind={part.kind}><b>{part.value}</b> {part.label}</span>)}</p>
      {playing > 0 ? <p className="sv-onair">In campo ora: {round.playingAhead} stanno vincendo, {round.playingBehind} no.</p> : null}
    </div>
  );
}

export function RoundTitle({ round }: { round: RoundBoard }) {
  return (
    <div className="sv-board-title">
      <h2>Turno {round.turn}{round.matchday ? ` · Giornata ${round.matchday}` : ""}</h2>
      {round.live ? <span className="sv-live">In corso</span> : null}
    </div>
  );
}

/** Cuore se la squadra sta passando o è passata, teschio se sta perdendo o ha perso, niente se la partita non è iniziata. */
export function teamMood(team: Pick<BoardTeam, "outcome" | "playing">): "heart" | "skull" | null {
  if (team.outcome === "won" || team.outcome === "postponed") return "heart";
  if (team.outcome === "lost") return "skull";
  if (team.playing) return team.playing.standing === "ahead" ? "heart" : "skull";
  return null;
}

export function teamNote(team: BoardTeam) {
  if (team.playing) return `${team.playing.halfTime ? "intervallo, " : ""}${STANDING[team.playing.standing]} · ${team.playing.score}`;
  return `${TEAM_STATE[team.outcome]}${team.match ? ` · ${team.match}` : ""}`;
}

/** Lo stato del turno in alto: titolo, barra di chi passa e chi cade. L'elenco delle squadre sta in «Tutte le squadre» (TopPicks). */
export function TurnPicks({ round, onTeam }: { round: RoundBoard; onTeam?: (clubId: string) => void }) {
  return (
    <section className="card stack sv-turn">
      <RoundTitle round={round} />
      <TurnBar round={round} />
      {round.teams.length > 0 ? (
        <details className="sv-all sv-concentration">
          <summary><span>Dove sono le scelte ({round.teams.length} squadre)</span><i aria-hidden="true" /></summary>
          <ClubChips teams={round.teams} onTeam={onTeam} />
        </details>
      ) : null}
      {round.teams.length === 0 ? <p className="muted">Nessuno ha scelto in questo turno.</p> : null}
      {round.noPick > 0 ? <p className="sv-dead">{round.noPick === 1 ? "1 percorso non ha scelto e non aveva squadre libere: eliminato." : `${round.noPick} percorsi non hanno scelto e non avevano squadre libere: eliminati.`}</p> : null}
    </section>
  );
}

/**
 * La concentrazione delle scelte: una pillola per squadra con quante persone l'hanno scelta.
 * Cuore o teschio seguono la partita: si aggiornano con il tabellone (stesso segno dei «tuoi percorsi»).
 */
export function ClubChips({ teams, onTeam, active }: { teams: BoardTeam[]; onTeam?: (clubId: string) => void; active?: string }) {
  const sorted = [...teams].sort((a, b) => b.paths - a.paths || a.name.localeCompare(b.name, "it"));
  return (
    <ul className="sv-clubchips" aria-label="Squadre scelte e quanti percorsi">
      {sorted.map((team) => {
        const mood = teamMood(team);
        const inner = (
          <>
            <SurvivorBadge teamName={team.name} size={24} />
            <b>{team.paths}</b>
            {mood === "skull" ? <Skull className="sv-skull" /> : mood === "heart" ? <Heart className="sv-heart" /> : null}
          </>
        );
        return (
          <li key={team.id} data-mood={mood ?? "none"} data-active={active === team.id}>
            {onTeam ? <button type="button" title={`${team.name}: ${teamNote(team)}`} onClick={() => onTeam(team.id)}>{inner}</button> : <span title={`${team.name}: ${teamNote(team)}`}>{inner}</span>}
          </li>
        );
      })}
    </ul>
  );
}
