"use client";

import { useState } from "react";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import type { Board, BoardTeam, RoundBoard } from "@/lib/survivor/board";

// I pezzi della Home: quanti sono ancora vivi e le scelte del turno, in poco spazio.

export const STANDING = { ahead: "sta vincendo", level: "sta pareggiando", behind: "sta perdendo" } as const;
const TEAM_STATE = { won: "ha vinto", lost: "eliminati", pending: "in attesa", postponed: "rinviata: passano" } as const;
const SHOWN_TEAMS = 8;

export const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

export function Skull({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M12 2c-5 0-9 3.6-9 8.4 0 2.7 1.3 4.8 3.2 6.2V20a2 2 0 0 0 2 2h1v-2.5h1.6V22h2.4v-2.5h1.6V22h1a2 2 0 0 0 2-2v-3.400c1.9-1.4 3.2-3.5 3.2-6.2C21 5.600 17 2 12 2ZM8.300 9a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600Zm7.400 0a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600ZM12 13.800l-1.4 2.700h2.800Z" />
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

/** Quanti percorsi sono ancora vivi e quanti caduti, con la barra che si svuota. */
export function SurvivorTotals({ board }: { board: Board }) {
  const total = board.alive + board.out;
  return (
    <div className="card sv-life">
      <div className="sv-life-numbers">
        <p data-kind="alive"><strong>{board.alive}</strong> <small>in gioco</small></p>
        <p data-kind="out"><Skull className="sv-skull" /><strong>{board.out}</strong> <small>{board.out === 1 ? "eliminato" : "eliminati"}</small></p>
      </div>
      {total > 0 ? (
        <>
          <div className="sv-split" aria-hidden="true">
            <i data-kind="alive" style={{ width: `${(board.alive / total) * 100}%` }} />
          </div>
          <small className="sv-life-note">{board.out === 0 ? "Tutti ancora vivi" : `Resiste il ${share(board.alive, total)}%`}</small>
        </>
      ) : null}
    </div>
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

/** Le scelte di tutti nel turno: una riga per squadra, la barra sta sullo sfondo. */
export function TurnPicks({ round, onTeam }: { round: RoundBoard; onTeam: (clubId: string) => void }) {
  const [all, setAll] = useState(false);
  const most = Math.max(1, ...round.teams.map((team) => team.people));
  return (
    <section className="card stack sv-turn">
      <RoundTitle round={round} />
      <TurnBar round={round} />
      {round.teams.length === 0 ? <p className="muted">Nessuno ha scelto in questo turno.</p> : (
        <ul className="sv-teams" aria-label="Squadre scelte e quante persone">
          {round.teams.slice(0, all ? undefined : SHOWN_TEAMS).map((team) => (
            <li key={team.id}>
              <button type="button" data-outcome={team.outcome} data-standing={team.playing?.standing} onClick={() => onTeam(team.id)}>
                <i style={{ width: `${(team.people / most) * 100}%` }} aria-hidden="true" />
                <SurvivorBadge teamName={team.name} size={22} />
                <span>
                  <strong>{team.name}</strong>
                  <small>{team.outcome === "lost" ? <Skull className="sv-skull" /> : null}{teamNote(team)}</small>
                </span>
                <b>{team.people}<small>{team.people === 1 ? "persona" : "persone"}</small></b>
              </button>
            </li>
          ))}
        </ul>
      )}
      {round.teams.length > SHOWN_TEAMS ? <button type="button" className="ghost" onClick={() => setAll(!all)}>{all ? "Mostra meno" : `Tutte le squadre scelte (${round.teams.length})`}</button> : null}
      {round.noPick > 0 ? <p className="sv-dead">{round.noPick === 1 ? "1 percorso non ha scelto e non aveva squadre libere: eliminato." : `${round.noPick} percorsi non hanno scelto e non avevano squadre libere: eliminati.`}</p> : null}
    </section>
  );
}
