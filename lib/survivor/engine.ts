// FantaSurvivor: la fotografia di un torneo e cosa se ne ricava. Niente database né rete.
import {
  clubChoices,
  pickOutcome,
  pickProblem,
  rebuyProblem,
  survivesTurn,
  tournamentVerdict,
  type PickOutcome,
  type SurvivorMatch,
  type TournamentVerdict,
} from "./rules";
import type { Competition } from "./competition";

/** Nei tornei di prova non c'è un orario: le scelte si chiudono solo con il tasto dell'admin. */
export const NO_DEADLINE = Date.UTC(2100, 0, 1);

export type Club = { id: string; code: string; name: string; short: string };
export type Result = { state: "winner" | "split"; pathIds: string[] };

export type Tournament = {
  id: string;
  seasonId: string;
  /** Assente nei tornei nati prima di Last Man Standing: Serie A. */
  competition?: Competition;
  /** Solo Premier: la stagione delle partite. */
  premierSeason?: string | null;
  name: string;
  startMatchday: number | null;
  status: "draft" | "open" | "finished";
  prizeText: string;
  isTest: boolean;
  result: Result | null;
};

export type TurnMatch = SurvivorMatch & {
  id: string;
  kickoffAt: number | null;
  /** Gol a partita finita, letti prima del verdetto. Solo per i colori a video: non elimina nessuno. */
  live?: [number, number] | null;
  /** Partita in corso: si mostra il parziale, non decide niente. */
  playing?: { goals: [number, number]; halfTime: boolean } | null;
};

export type Turn = {
  id: string;
  number: number;
  /** Giornata di campionato; vuota nei tornei di prova. */
  matchday: number | null;
  deadlineAt: number;
  lockedAt: number | null;
  settledAt: number | null;
  matches: TurnMatch[];
};

export type Player = { id: string; userId: string | null; name: string; email: string | null; inviteCode: string; enteredAt: number };

export type Path = {
  id: string;
  playerId: string;
  slot: number;
  status: "alive" | "out";
  eliminatedTurn: number | null;
  paid: boolean;
  /** Fuori dal gioco per ora: tolto dall'admin oppure con «Ho pagato» non ancora premuto. */
  excluded: boolean;
  /** Tolto dall'admin (per esempio perché non ha pagato). */
  removed: boolean;
  /** «Ho pagato» non ancora premuto: il percorso non gioca, e non viene eliminato. */
  unclaimed: boolean;
  createdAt?: number;
};

/** Un iscritto arrivato grazie a un giocatore: dal suo link, oppure collegato a mano dall'admin. */
export type Invite = {
  id: string;
  inviterPlayerId: string;
  inviteeUserId: string;
  inviteeName: string;
  /** Quando l'invito ha «contato»; null finché l'amico non preme «Ho pagato». */
  qualifiedAt: number | null;
};

export type Pick = { id: string; pathId: string; turnId: string; clubId: string; cycle: number; outcome: PickOutcome };
export type Rebuy = { id: string; pathId: string; eliminatedTurn: number; paid: boolean };

export type Snapshot = {
  tournament: Tournament;
  clubs: Club[];
  turns: Turn[];
  players: Player[];
  paths: Path[];
  picks: Pick[];
  rebuys: Rebuy[];
  invites?: Invite[];
};

export function turnClosed(turn: Turn, now: number) {
  return turn.lockedAt !== null || now >= turn.deadlineAt;
}

/** Quando il torneo «inizia»: la chiusura del primo turno. */
export function startsAt(snapshot: Snapshot): number | null {
  const first = snapshot.turns.find((turn) => turn.number === 1);
  if (first) return first.lockedAt ?? (first.deadlineAt >= NO_DEADLINE ? null : first.deadlineAt);
  return null;
}

export function started(snapshot: Snapshot, now: number) {
  const at = startsAt(snapshot);
  return at !== null && now >= at;
}

/** Il primo turno non ancora risolto. */
export function currentTurn(snapshot: Snapshot): Turn | null {
  return snapshot.turns.find((turn) => turn.settledAt === null) ?? null;
}

export function lastSettledTurn(snapshot: Snapshot): Turn | null {
  return [...snapshot.turns].reverse().find((turn) => turn.settledAt !== null) ?? null;
}

/** Le squadre già scelte da un percorso, in ordine di turno, senza quella del turno indicato. */
export function usedClubs(snapshot: Snapshot, pathId: string, exceptTurnId?: string) {
  const order = new Map(snapshot.turns.map((turn) => [turn.id, turn.number]));
  return snapshot.picks
    .filter((pick) => pick.pathId === pathId && pick.turnId !== exceptTurnId)
    .sort((left, right) => (order.get(left.turnId) ?? 0) - (order.get(right.turnId) ?? 0))
    .map((pick) => pick.clubId);
}

/** Per un percorso: perché una squadra non si può scegliere, oppure null. Le usate si contano una volta sola. */
export function choiceChecker(snapshot: Snapshot, path: Path, turn: Turn, now: number) {
  // Chi ha ancora un turno prima da risolvere non è «avanti».
  const base = {
    pathAlive: path.status === "alive",
    excluded: path.excluded,
    unclaimed: path.unclaimed,
    now,
    deadline: turn.lockedAt ?? turn.deadlineAt,
    allClubIds: snapshot.clubs.map((club) => club.id),
    used: usedClubs(snapshot, path.id, turn.id),
    matches: turn.matches,
  };
  return (clubId: string) => pickProblem({ ...base, clubId });
}

/** Il percorso può cambiare la scelta nel turno in corso: perché no, oppure null. */
export function choiceProblem(snapshot: Snapshot, path: Path, turn: Turn, clubId: string, now: number) {
  return choiceChecker(snapshot, path, turn, now)(clubId);
}

export function cycleFor(snapshot: Snapshot, pathId: string, turnId: string) {
  return clubChoices(snapshot.clubs.map((club) => club.id), usedClubs(snapshot, pathId, turnId)).cycle;
}

export function rebuyCheck(snapshot: Snapshot, path: Path, now: number): string | null {
  if (snapshot.tournament.status !== "open") return "Il torneo non è in corso.";
  const next = path.eliminatedTurn === null ? undefined : snapshot.turns.find((turn) => turn.number === path.eliminatedTurn! + 1);
  return rebuyProblem({
    pathAlive: path.status === "alive",
    excluded: path.excluded,
    eliminatedTurn: path.eliminatedTurn,
    pastRebuys: snapshot.rebuys.filter((rebuy) => rebuy.pathId === path.id).map((rebuy) => rebuy.eliminatedTurn),
    nextDeadline: next ? next.lockedAt ?? next.deadlineAt : null,
    now,
  });
}

/**
 * Cosa succede risolvendo un turno chiuso. `null` finché manca almeno un risultato che serve.
 * Chi non ha scelto è eliminato.
 */
export function settlement(snapshot: Snapshot, turn: Turn, now: number) {
  if (turn.settledAt !== null || !turnClosed(turn, now)) return null;
  const outcomes: { pickId: string; outcome: PickOutcome }[] = [];
  const eliminated: string[] = [];
  for (const path of snapshot.paths) {
    if (path.status !== "alive" || path.excluded) continue;
    const pick = snapshot.picks.find((item) => item.pathId === path.id && item.turnId === turn.id);
    const outcome = pick ? pickOutcome(pick.clubId, turn.matches) : null;
    const survives = survivesTurn(outcome);
    if (survives === "pending") return null;
    if (pick && outcome) outcomes.push({ pickId: pick.id, outcome });
    if (!survives) eliminated.push(path.id);
  }
  return { outcomes, eliminated };
}

/** Il giudizio sul torneo dopo l'ultimo turno risolto. */
export function verdict(snapshot: Snapshot, now: number): TournamentVerdict {
  if (!lastSettledTurn(snapshot)) return { state: "running" };
  const owner = new Map(snapshot.players.map((player) => [player.id, player.userId ?? player.id]));
  return tournamentVerdict(snapshot.paths.map((path) => ({
    pathId: path.id,
    userId: owner.get(path.playerId) ?? path.playerId,
    alive: path.status === "alive",
    excluded: path.excluded,
    eliminatedTurn: path.eliminatedTurn,
    canRebuy: path.status === "out" && rebuyCheck(snapshot, path, now) === null,
  })), currentTurn(snapshot) === null);
}
