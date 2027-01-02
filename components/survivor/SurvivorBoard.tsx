"use client";

import { useT } from "@/components/i18n/LanguageProvider";
import type { Translate } from "@/lib/i18n/language";
import type { Board, BoardTeam, RoundBoard, Standing } from "@/lib/survivor/board";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";

// I pezzi del tabellone: quanti sono ancora in gioco e le scelte del turno, in poco spazio.

export const standingText = (standing: Standing, t: Translate) => ({
  ahead: t("sta vincendo", "winning"),
  level: t("sta pareggiando", "drawing"),
  behind: t("sta perdendo", "losing"),
})[standing];
const outcomeText = (outcome: BoardTeam["outcome"], t: Translate) => ({
  won: t("ha vinto", "won"),
  lost: t("eliminati", "knocked out"),
  pending: t("in attesa", "waiting"),
  postponed: t("rinviata: passano", "postponed: they go through"),
})[outcome];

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

/** Quanti percorsi sono ancora in gioco e quanti eliminati: barra verde su fondo scuro. I nomi stanno in «Giocatori». */
export function SurvivorTotals({ board }: { board: Board }) {
  const t = useT();
  const total = board.alive + board.out;
  return (
    <section className="card sv-life">
      <div className="sv-life-numbers">
        <p data-kind="alive"><Heart className="sv-heart" /><strong>{board.alive}</strong> <small>{t("in gioco", "still in")}</small></p>
        <p data-kind="out"><Skull className="sv-skull" /><strong>{board.out}</strong> <small>{board.out === 1 ? t("eliminato", "out") : t("eliminati", "out")}</small></p>
      </div>
      {total > 0 ? (
        <>
          <div className="sv-split" aria-hidden="true">
            <i data-kind="alive" style={{ width: `${(board.alive / total) * 100}%` }} />
          </div>
          <small className="sv-life-note">{board.out === 0 ? t("Tutti ancora vivi", "Everyone is still alive") : t(`Resiste il ${share(board.alive, total)}%`, `${share(board.alive, total)}% still standing`)}</small>
        </>
      ) : null}
    </section>
  );
}

/** Com'è messo il turno: passati, in attesa, fuori. */
export function TurnBar({ round }: { round: RoundBoard }) {
  const t = useT();
  const total = round.passed + round.waiting + round.out;
  if (total === 0) return null;
  const playing = round.playingAhead + round.playingBehind;
  const parts = [
    { kind: "passed", value: round.passed, label: t("passati", "through") },
    { kind: "waiting", value: round.waiting, label: t("in attesa", "waiting") },
    { kind: "out", value: round.out, label: t("fuori", "out") },
  ].filter((part) => part.value > 0);
  return (
    <div className="sv-turnbar">
      <div className="sv-split" aria-hidden="true">
        {parts.map((part) => <i key={part.kind} data-kind={part.kind} style={{ width: `${(part.value / total) * 100}%` }} />)}
      </div>
      <p>{parts.map((part) => <span key={part.kind} data-kind={part.kind}><b>{part.value}</b> {part.label}</span>)}</p>
      {playing > 0 ? <p className="sv-onair">{t(`In campo ora: ${round.playingAhead} stanno vincendo, ${round.playingBehind} no.`, `Playing now: ${round.playingAhead} winning, ${round.playingBehind} not.`)}</p> : null}
    </div>
  );
}

export function RoundTitle({ round }: { round: RoundBoard }) {
  const t = useT();
  return (
    <div className="sv-board-title">
      <h2>{t("Turno", "Round")} {round.turn}{round.matchday ? ` · ${t("Giornata", "Matchday")} ${round.matchday}` : ""}</h2>
      {round.live ? <span className="sv-live">{t("In corso", "Live")}</span> : null}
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

export function teamNote(team: BoardTeam, t: Translate) {
  if (team.playing) return `${team.playing.halfTime ? t("intervallo, ", "half-time, ") : ""}${standingText(team.playing.standing, t)} · ${team.playing.score}`;
  return `${outcomeText(team.outcome, t)}${team.match ? ` · ${team.match}` : ""}`;
}

/** Lo stato del turno: al tocco si aprono in «Giornate» le scelte, squadra per squadra. */
export function TurnPicks({ round, onOpen }: { round: RoundBoard; onOpen: () => void }) {
  const t = useT();
  return (
    <button type="button" className="card stack sv-turn sv-turn-open" onClick={onOpen}>
      <RoundTitle round={round} />
      <TurnBar round={round} />
      {round.teams.length === 0 ? <span className="muted">{t("Nessuno ha scelto in questo turno.", "Nobody picked in this round.")}</span> : null}
      {round.noPick > 0 ? <span className="sv-dead">{round.noPick === 1 ? t("1 giocatore non ha scelto e non aveva squadre libere: eliminato.", "1 player didn't pick and had no teams left: out.") : t(`${round.noPick} giocatori non hanno scelto e non avevano squadre libere: eliminati.`, `${round.noPick} players didn't pick and had no teams left: out.`)}</span> : null}
      <span className="sv-turn-go">{t("Vedi le scelte squadra per squadra ›", "See the picks team by team ›")}</span>
    </button>
  );
}

/** Il «club» di chi non ha scelto. */
export const NO_PICK = "nessuna";

/**
 * La concentrazione delle scelte: una pillola per squadra con quanti percorsi l'hanno scelta.
 * Cuore o teschio seguono la partita: si aggiornano con il tabellone (stesso segno dei «tuoi percorsi»).
 */
export function ClubChips({ teams, noPick = 0, onTeam }: {
  teams: BoardTeam[];
  /** Giocatori senza scelta: hanno una pillola a parte. */
  noPick?: number;
  onTeam: (clubId: string) => void;
}) {
  const t = useT();
  const sorted = [...teams].sort((a, b) => b.paths - a.paths || a.name.localeCompare(b.name, "it"));
  return (
    <ul className="sv-clubchips" aria-label={t("Squadre scelte e quanti giocatori", "Teams picked and by how many players")}>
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
          <li key={team.id} data-mood={mood ?? "none"}>
            <button type="button" title={`${team.name}: ${teamNote(team, t)}`} aria-label={`${team.name}, ${team.paths}: ${teamNote(team, t)}`} onClick={() => onTeam(team.id)}>{inner}</button>
          </li>
        );
      })}
      {noPick > 0 ? (
        <li data-mood="skull">
          <button type="button" onClick={() => onTeam(NO_PICK)}><span>{t("Senza scelta", "No pick")}</span><b>{noPick}</b><Skull className="sv-skull" /></button>
        </li>
      ) : null}
    </ul>
  );
}
