// Cosa arriva al telefono. Qui si decide cosa si vede: le scelte altrui solo a turno chiuso.
import {
  choiceProblem,
  currentTurn,
  rebuyCheck,
  startsAt,
  started,
  turnClosed,
  verdict,
  type Path,
  type Snapshot,
} from "./engine";
import { beforeStart, nextPaidSlot, REFERRAL_SLOT, type PickOutcome } from "./rules";

export function pathLabel(slot: number) {
  return slot === REFERRAL_SLOT ? "Percorso regalo" : `Percorso ${slot}`;
}

function clubLookup(snapshot: Snapshot) {
  return new Map(snapshot.clubs.map((club) => [club.id, club]));
}

export type ClubView = { id: string; name: string; short: string };

export type ChoiceView = ClubView & {
  opponent: string;
  home: boolean;
  /** Perché non si può scegliere; null se si può. */
  blocked: string | null;
};

export type HistoryView = { turn: number; club: ClubView; outcome: PickOutcome };

export type PathView = {
  id: string;
  label: string;
  alive: boolean;
  excluded: boolean;
  eliminatedTurn: number | null;
  paid: boolean;
  referral: boolean;
  /** La squadra scelta nel turno in corso. */
  pick: ClubView | null;
  choices: ChoiceView[];
  history: HistoryView[];
  rebuyOpen: boolean;
};

function plainClub(clubs: ReturnType<typeof clubLookup>, id: string): ClubView {
  const club = clubs.get(id);
  return { id, name: club?.name ?? "Squadra", short: club?.short ?? "?" };
}

function pathView(snapshot: Snapshot, path: Path, now: number): PathView {
  const clubs = clubLookup(snapshot);
  const turn = currentTurn(snapshot);
  const open = turn !== null && !turnClosed(turn, now) && snapshot.tournament.status === "open";
  const order = new Map(snapshot.turns.map((item) => [item.id, item.number]));
  const picks = snapshot.picks.filter((pick) => pick.pathId === path.id);
  const current = turn ? picks.find((pick) => pick.turnId === turn.id) : undefined;
  const choices: ChoiceView[] = [];
  if (turn && open && path.status === "alive" && !path.excluded) {
    for (const match of turn.matches) {
      for (const [id, other, home] of [[match.homeClubId, match.awayClubId, true], [match.awayClubId, match.homeClubId, false]] as const) {
        choices.push({
          ...plainClub(clubs, id),
          opponent: plainClub(clubs, other).short,
          home,
          blocked: choiceProblem(snapshot, path, turn, id, now),
        });
      }
    }
  }
  return {
    id: path.id,
    label: pathLabel(path.slot),
    alive: path.status === "alive",
    excluded: path.excluded,
    eliminatedTurn: path.eliminatedTurn,
    paid: path.paid,
    referral: path.slot === REFERRAL_SLOT,
    pick: current ? plainClub(clubs, current.clubId) : null,
    choices,
    history: picks
      .filter((pick) => pick.turnId !== turn?.id || pick.outcome !== "pending")
      .map((pick) => ({ turn: order.get(pick.turnId) ?? 0, club: plainClub(clubs, pick.clubId), outcome: pick.outcome }))
      .sort((left, right) => left.turn - right.turn),
    rebuyOpen: path.status === "out" && rebuyCheck(snapshot, path, now) === null,
  };
}

export type StandingView = {
  playerId: string;
  name: string;
  mine: boolean;
  alive: number;
  paths: { label: string; alive: boolean; eliminatedTurn: number | null; pick: ClubView | null }[];
};

export type PlayerView = ReturnType<typeof playerView>;

export function playerView(snapshot: Snapshot, userId: string, now: number) {
  const clubs = clubLookup(snapshot);
  const me = snapshot.players.find((player) => player.userId === userId) ?? null;
  const turn = currentTurn(snapshot);
  const closed = turn ? turnClosed(turn, now) : false;
  const open = snapshot.tournament.status === "open";
  const notStarted = open && beforeStart(now, startsAt(snapshot));
  const mine = me ? snapshot.paths.filter((path) => path.playerId === me.id).sort((a, b) => a.slot - b.slot) : [];
  // A turno ancora aperto le scelte degli altri non partono proprio dal server.
  const shown = turn && closed ? turn : [...snapshot.turns].reverse().find((item) => item.settledAt !== null) ?? null;

  const standings: StandingView[] = snapshot.players.map((player) => {
    const paths = snapshot.paths.filter((path) => path.playerId === player.id && !path.excluded).sort((a, b) => a.slot - b.slot);
    return {
      playerId: player.id,
      name: player.name,
      mine: player.id === me?.id,
      alive: paths.filter((path) => path.status === "alive").length,
      paths: paths.map((path) => {
        const pick = shown ? snapshot.picks.find((item) => item.pathId === path.id && item.turnId === shown.id) : undefined;
        return {
          label: pathLabel(path.slot),
          alive: path.status === "alive",
          eliminatedTurn: path.eliminatedTurn,
          pick: pick ? plainClub(clubs, pick.clubId) : null,
        };
      }),
    };
  }).filter((row) => row.paths.length > 0)
    .sort((left, right) => right.alive - left.alive || left.name.localeCompare(right.name, "it"));

  const winners = (snapshot.tournament.result?.pathIds ?? []).map((id) => {
    const path = snapshot.paths.find((item) => item.id === id);
    const player = snapshot.players.find((item) => item.id === path?.playerId);
    return { name: player?.name ?? "Giocatore", label: path ? pathLabel(path.slot) : "" };
  });

  return {
    tournament: {
      id: snapshot.tournament.id,
      name: snapshot.tournament.name,
      prizeText: snapshot.tournament.prizeText,
      isTest: snapshot.tournament.isTest,
      finished: snapshot.tournament.status === "finished",
      split: snapshot.tournament.result?.state === "split",
      winners,
    },
    entered: me !== null,
    started: started(snapshot, now),
    canEnter: me === null && notStarted,
    canAddPath: me !== null && notStarted && nextPaidSlot(mine.map((path) => path.slot)) !== null,
    inviteCode: me && notStarted && !mine.some((path) => path.slot === REFERRAL_SLOT) ? me.inviteCode : null,
    turn: turn ? {
      number: turn.number,
      matchday: turn.matchday,
      deadlineAt: turn.matchday === null ? null : turn.lockedAt ?? turn.deadlineAt,
      closed,
      matches: turn.matches.map((match) => ({
        id: match.id,
        home: plainClub(clubs, match.homeClubId),
        away: plainClub(clubs, match.awayClubId),
        homeGoals: match.homeGoals,
        awayGoals: match.awayGoals,
        held: match.held,
      })),
    } : null,
    paths: mine.map((path) => pathView(snapshot, path, now)),
    standingsTurn: shown?.number ?? null,
    standings,
  };
}

export type AdminView = ReturnType<typeof adminView>;

export function adminView(snapshot: Snapshot, now: number) {
  const clubs = clubLookup(snapshot);
  const turn = currentTurn(snapshot);
  const last = [...snapshot.turns].reverse().find((item) => item.settledAt !== null) ?? null;
  const closed = turn ? turnClosed(turn, now) : false;
  const clubIds = snapshot.clubs.map((club) => club.id);
  const turnNumber = new Map(snapshot.turns.map((item) => [item.id, item.number]));
  const judged = verdict(snapshot, now);

  const players = snapshot.players.map((player) => ({
    id: player.id,
    name: player.name,
    email: player.email,
    fake: player.userId === null,
    paths: snapshot.paths.filter((path) => path.playerId === player.id).sort((a, b) => a.slot - b.slot).map((path) => {
      const current = turn ? snapshot.picks.find((pick) => pick.pathId === path.id && pick.turnId === turn.id) : undefined;
      return {
        id: path.id,
        label: pathLabel(path.slot),
        alive: path.status === "alive",
        eliminatedTurn: path.eliminatedTurn,
        paid: path.paid,
        excluded: path.excluded,
        pickClubId: current?.clubId ?? null,
        /** Squadre che si possono scegliere adesso per questo percorso. */
        options: turn && !closed && path.status === "alive" && !path.excluded
          ? clubIds.filter((id) => choiceProblem(snapshot, path, turn, id, now) === null)
          : [],
        history: snapshot.picks
          .filter((pick) => pick.pathId === path.id)
          .map((pick) => ({ turn: turnNumber.get(pick.turnId) ?? 0, short: clubs.get(pick.clubId)?.short ?? "?", outcome: pick.outcome }))
          .sort((a, b) => a.turn - b.turn),
        rebuyProblem: path.status === "out" ? rebuyCheck(snapshot, path, now) : null,
        canRebuy: path.status === "out" && rebuyCheck(snapshot, path, now) === null,
        rebuys: snapshot.rebuys.filter((rebuy) => rebuy.pathId === path.id).sort((a, b) => a.eliminatedTurn - b.eliminatedTurn),
      };
    }),
  })).sort((left, right) => left.name.localeCompare(right.name, "it"));

  return {
    tournament: snapshot.tournament,
    started: started(snapshot, now),
    clubs: snapshot.clubs.map((club) => ({ id: club.id, name: club.name, short: club.short })),
    turn: turn ? {
      id: turn.id,
      number: turn.number,
      matchday: turn.matchday,
      deadlineAt: turn.matchday === null ? null : turn.lockedAt ?? turn.deadlineAt,
      closed,
      matches: turn.matches.map((match) => ({
        id: match.id,
        homeClubId: match.homeClubId,
        awayClubId: match.awayClubId,
        homeGoals: match.homeGoals,
        awayGoals: match.awayGoals,
        finished: match.finished,
        held: match.held,
      })),
    } : null,
    lastSettled: last?.number ?? null,
    verdict: judged.state,
    players,
  };
}
