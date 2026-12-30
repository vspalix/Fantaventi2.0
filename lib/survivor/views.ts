// Cosa arriva al telefono. Qui si decide cosa si vede: le scelte altrui solo a turno chiuso.
import {
  choiceChecker,
  currentTurn,
  heldClubs,
  rebuyCheck,
  startsAt,
  started,
  turnClosed,
  verdict,
  withAutoPicks,
  type Path,
  type Snapshot,
} from "./engine";
import { boardView, matchViews, shownMatch } from "./board";
import { isReadableCode } from "./invite";
import { inviteOf, pathLabel } from "./labels";
import { broughtBy, inviteRanking } from "./referrals";
import { beforeStart, isReferralSlot, nextPaidSlot, nextReferralSlot, type PickOutcome } from "./rules";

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
  /** Tolto dall'admin. */
  excluded: boolean;
  /** Prima di giocare va premuto «Ho pagato». */
  unclaimed: boolean;
  missed: boolean;
  eliminatedTurn: number | null;
  paid: boolean;
  referral: boolean;
  /** Per un percorso in regalo: il nome dell'iscritto che l'ha fatto arrivare. */
  thanksTo: string | null;
  /** La squadra scelta nel turno in corso. */
  pick: ClubView | null;
  /** La partita della squadra scelta è rinviata e c'è ancora tempo per cambiare. */
  pickHeld: boolean;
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
    const problem = choiceChecker(snapshot, path, turn, now);
    for (const match of turn.matches) {
      for (const [id, other, home] of [[match.homeClubId, match.awayClubId, true], [match.awayClubId, match.homeClubId, false]] as const) {
        choices.push({
          ...plainClub(clubs, id),
          opponent: plainClub(clubs, other).short,
          home,
          blocked: problem(id),
        });
      }
    }
  }
  return {
    id: path.id,
    label: pathLabel(path, snapshot.paths),
    alive: path.status === "alive",
    excluded: path.removed,
    unclaimed: path.unclaimed,
    /** Torneo iniziato senza «Ho pagato»: questo percorso non partecipa più. */
    missed: path.unclaimed && started(snapshot, now),
    eliminatedTurn: path.eliminatedTurn,
    paid: path.paid,
    referral: isReferralSlot(path.slot),
    thanksTo: inviteOf(path, snapshot.invites)?.inviteeName ?? null,
    pick: current ? plainClub(clubs, current.clubId) : null,
    pickHeld: Boolean(open && current && path.status === "alive" && !path.excluded && heldClubs(turn!).includes(current.clubId)),
    choices,
    history: picks
      .filter((pick) => pick.turnId !== turn?.id || pick.outcome !== "pending")
      .map((pick) => ({ turn: order.get(pick.turnId) ?? 0, club: plainClub(clubs, pick.clubId), outcome: pick.outcome }))
      .sort((left, right) => left.turn - right.turn),
    rebuyOpen: path.status === "out" && rebuyCheck(snapshot, path, now) === null,
  };
}

export type PlayerView = ReturnType<typeof playerView>;

export function playerView(raw: Snapshot, userId: string, now: number) {
  const snapshot = withAutoPicks(raw, now);
  const clubs = clubLookup(snapshot);
  const me = snapshot.players.find((player) => player.userId === userId) ?? null;
  const turn = currentTurn(snapshot);
  const closed = turn ? turnClosed(turn, now) : false;
  const open = snapshot.tournament.status === "open";
  const notStarted = open && beforeStart(now, startsAt(snapshot));
  const mine = me ? snapshot.paths.filter((path) => path.playerId === me.id).sort((a, b) => a.slot - b.slot) : [];
  const winners = (snapshot.tournament.result?.pathIds ?? []).map((id) => {
    const path = snapshot.paths.find((item) => item.id === id);
    const player = snapshot.players.find((item) => item.id === path?.playerId);
    return { name: player?.name ?? "Giocatore", label: path ? pathLabel(path, snapshot.paths) : "" };
  });

  const brought = me ? broughtBy(snapshot, started(snapshot, now)).get(me.id) : undefined;

  return {
    /** L'ora del server: il conto alla rovescia parte da qui, non dall'orologio del telefono. */
    now,
    tournament: {
      id: snapshot.tournament.id,
      competition: snapshot.tournament.competition ?? "serie-a",
      name: snapshot.tournament.name,
      prizeText: snapshot.tournament.prizeText,
      isTest: snapshot.tournament.isTest,
      finished: snapshot.tournament.status === "finished",
      split: snapshot.tournament.result?.state === "split",
      winners,
    },
    /** Lo username di chi guarda, per la causale del pagamento. */
    myName: me?.name ?? null,
    // Iscritto è chi ha almeno un percorso: un Ambassador può avere il codice senza giocare.
    entered: mine.length > 0,
    started: started(snapshot, now),
    canEnter: mine.length === 0 && notStarted,
    canAddPath: mine.length > 0 && notStarted && nextPaidSlot(mine.map((path) => path.slot)) !== null,
    /** Si mostra finché ci si può iscrivere, anche a regali finiti: ogni persona portata conta. */
    inviteCode: me && notStarted ? me.inviteCode : null,
    /** I percorsi in regalo sono finiti. */
    giftsDone: nextReferralSlot(mine.map((path) => path.slot)) === null,
    /** Quante persone ho portato: solo i numeri. */
    invites: { confirmed: brought?.confirmed.length ?? 0, waiting: brought?.waiting.length ?? 0 },
    turn: turn ? {
      number: turn.number,
      matchday: turn.matchday,
      deadlineAt: turn.matchday === null ? null : turn.lockedAt ?? turn.deadlineAt,
      closed,
      matches: matchViews(snapshot, turn.matches),
    } : null,
    paths: mine.map((path) => pathView(snapshot, path, now)),
    board: boardView(snapshot, userId, now),
    calendar: snapshot.turns.map((item) => ({ turn: item.number, matchday: item.matchday, matches: matchViews(snapshot, item.matches) })),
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

  const invites = snapshot.invites ?? [];
  const playerName = new Map(snapshot.players.map((player) => [player.id, player.name]));
  const inviterOf = new Map(invites.map((invite) => [invite.inviteeUserId, playerName.get(invite.inviterPlayerId) ?? "Giocatore"]));
  /** Gli inviti che hanno già un percorso, per iscritto invitato. */
  const linked = new Set(snapshot.paths.flatMap((path) => inviteOf(path, invites)?.inviteeUserId ?? []));

  const players = snapshot.players.map((player) => ({
    id: player.id,
    code: isReadableCode(player.inviteCode) ? player.inviteCode : null,
    /** Chi l'ha invitato in Survivor. */
    invitedBy: player.userId ? inviterOf.get(player.userId) ?? null : null,
    /** Chi ha invitato, e se gli ha già fruttato un percorso. */
    invited: invites.filter((invite) => invite.inviterPlayerId === player.id).map((invite) => ({
      name: invite.inviteeName,
      state: linked.has(invite.inviteeUserId) ? "gift" as const : invite.qualifiedAt === null ? "waiting" as const : "nogift" as const,
    })),
    name: player.name,
    email: player.email,
    fake: player.userId === null,
    canAddPaid: nextPaidSlot(snapshot.paths.filter((path) => path.playerId === player.id).map((path) => path.slot)) !== null,
    canAddReferral: nextReferralSlot(snapshot.paths.filter((path) => path.playerId === player.id).map((path) => path.slot)) !== null,
    paths: snapshot.paths.filter((path) => path.playerId === player.id).sort((a, b) => a.slot - b.slot).map((path) => {
      const current = turn ? snapshot.picks.find((pick) => pick.pathId === path.id && pick.turnId === turn.id) : undefined;
      return {
        id: path.id,
        label: pathLabel(path, snapshot.paths),
        referral: isReferralSlot(path.slot),
        broughtBy: inviteOf(path, invites)?.inviteeName ?? null,
        /** Un percorso a pagamento può essere segnato come referral, e viceversa. */
        canBeReferral: !isReferralSlot(path.slot) && nextReferralSlot(snapshot.paths.filter((other) => other.playerId === player.id).map((other) => other.slot)) !== null,
        canBePaid: isReferralSlot(path.slot) && nextPaidSlot(snapshot.paths.filter((other) => other.playerId === player.id).map((other) => other.slot)) !== null,
        alive: path.status === "alive",
        eliminatedTurn: path.eliminatedTurn,
        paid: path.paid,
        excluded: path.removed,
        /** «Ho pagato» non ancora premuto. */
        unclaimed: path.unclaimed,
        missed: path.unclaimed && started(snapshot, now),
        pickClubId: current?.clubId ?? null,
        /** Squadre che si possono scegliere adesso per questo percorso. */
        options: turn && !closed && path.status === "alive" && !path.excluded
          ? clubIds.filter(((problem) => (id: string) => problem(id) === null)(choiceChecker(snapshot, path, turn, now)))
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
  }))
    // Chi è solo Ambassador non gioca: non sta fra i giocatori.
    .filter((player) => player.paths.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name, "it"));

  // Gli stessi conti che vedono i giocatori: nel turno in corso chi ha già perso è tra gli eliminati.
  const board = boardView(snapshot, null, now);
  return {
    tournament: snapshot.tournament,
    started: started(snapshot, now),
    /** Percorsi in gioco ed eliminati come li vedono i giocatori; `live`: il turno non è ancora chiuso. */
    standing: { alive: board.alive, out: board.out, live: board.rounds[0]?.live ?? false },
    /** Iscritti veri ancora senza un percorso collegato: l'elenco di «Grazie a chi si è iscritto?», uno per tutti. */
    invitable: snapshot.players.flatMap((player) => (player.userId && !linked.has(player.userId) && snapshot.paths.some((path) => path.playerId === player.id)
      ? [{ userId: player.userId, playerId: player.id, name: player.name, inviterPlayerId: invites.find((invite) => invite.inviteeUserId === player.userId)?.inviterPlayerId ?? null }]
      : [])),
    clubs: snapshot.clubs.map((club) => ({ id: club.id, name: club.name, short: club.short })),
    turn: turn ? {
      id: turn.id,
      number: turn.number,
      matchday: turn.matchday,
      deadlineAt: turn.matchday === null ? null : turn.lockedAt ?? turn.deadlineAt,
      closed,
      // Come per i giocatori: a partita finita si vede il risultato provvisorio, in attesa del verdetto.
      matches: turn.matches.map(shownMatch).map((match) => ({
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
    /** Chi ha portato più persone, per il premio. */
    ranking: inviteRanking(snapshot, started(snapshot, now)),
  };
}
