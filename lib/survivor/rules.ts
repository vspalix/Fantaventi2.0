// Survivor: le regole del gioco, senza database né rete. Prove in scripts/test-survivor.ts.
// «Turno» è il numero progressivo dentro il torneo (1, 2, 3…), non la giornata di Serie A.

/** Cinque percorsi al massimo per account: tre a pagamento (posti 1-3) e due regalati dal referral (posti 4-5). */
export const PAID_SLOTS = [1, 2, 3] as const;
export const REFERRAL_SLOTS = [4, 5] as const;

export function isReferralSlot(slot: number) {
  return (REFERRAL_SLOTS as readonly number[]).includes(slot);
}
/** Fino a questo turno di eliminazione il rebuy è illimitato. */
export const FREE_REBUY_UNTIL = 5;
/** Dopo i turni liberi, un solo rebuy per percorso fino a questo turno compreso. Poi mai più. */
export const LAST_REBUY_TURN = 7;

export type SurvivorMatch = {
  homeClubId: string;
  awayClubId: string;
  homeGoals: number | null;
  awayGoals: number | null;
  finished: boolean;
  /** Rinviata o sospesa. */
  held: boolean;
};

export type PickOutcome = "pending" | "won" | "lost" | "postponed";

function matchOf(clubId: string, matches: readonly SurvivorMatch[]) {
  return matches.find((match) => match.homeClubId === clubId || match.awayClubId === clubId) ?? null;
}

/** Oltre questa distanza dal resto della giornata la partita è stata spostata: vale come rinviata. */
const MOVED_AFTER = 6 * 86_400_000;

/** Per ogni orario di una giornata: è lontano dalle altre partite (recupero o anticipo di settimane)? */
export function movedKickoffs(kickoffs: readonly number[]): boolean[] {
  const sorted = [...kickoffs].sort((left, right) => left - right);
  const centre = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return kickoffs.map((time) => Math.abs(time - centre) > MOVED_AFTER);
}

/** Si chiude alla prima partita del turno. Le rinviate non contano. */
export function turnDeadline(kickoffs: readonly { kickoffAt: number; held: boolean }[]): number | null {
  const times = kickoffs.filter((match) => !match.held).map((match) => match.kickoffAt);
  return times.length > 0 ? Math.min(...times) : null;
}

/**
 * Le squadre ancora libere per un percorso. `used` è la storia del percorso in ordine.
 * Finite tutte, si ricomincia: `cycle` dice in quale giro si è.
 */
export function clubChoices(allClubIds: readonly string[], used: readonly string[]) {
  const size = allClubIds.length;
  const cycle = size > 0 ? Math.floor(used.length / size) : 0;
  const taken = new Set(used.slice(cycle * size));
  return { cycle, available: allClubIds.filter((id) => !taken.has(id)) };
}

/** Perché la scelta non si può salvare, oppure null. */
export function pickProblem(input: {
  pathAlive: boolean;
  excluded: boolean;
  /** «Ho pagato» non ancora premuto. */
  unclaimed?: boolean;
  now: number;
  deadline: number | null;
  clubId: string;
  allClubIds: readonly string[];
  used: readonly string[];
  matches: readonly SurvivorMatch[];
}): string | null {
  if (input.unclaimed) return "Prima di giocare premi «Ho pagato».";
  if (input.excluded) return "Questo percorso è stato escluso dal torneo.";
  if (!input.pathAlive) return "Questo percorso è stato eliminato.";
  if (input.deadline === null) return "Il turno non è ancora pronto.";
  if (input.now >= input.deadline) return "Le scelte di questo turno sono chiuse.";
  const match = matchOf(input.clubId, input.matches);
  if (!match) return "Questa squadra non gioca in questo turno.";
  if (match.held) return "La partita di questa squadra è rinviata: scegline un'altra.";
  if (!clubChoices(input.allClubIds, input.used).available.includes(input.clubId)) {
    return "Hai già usato questa squadra in questo percorso.";
  }
  return null;
}

/** Passa solo chi vince. Rinviata o sospesa dopo la chiusura: il percorso passa, la squadra resta usata. */
export function pickOutcome(clubId: string, matches: readonly SurvivorMatch[]): PickOutcome {
  const match = matchOf(clubId, matches);
  if (!match) return "pending";
  if (match.held) return "postponed";
  if (!match.finished || match.homeGoals === null || match.awayGoals === null) return "pending";
  const [mine, theirs] = match.homeClubId === clubId
    ? [match.homeGoals, match.awayGoals]
    : [match.awayGoals, match.homeGoals];
  return mine > theirs ? "won" : "lost";
}

/** Chi alla chiusura non ha scelto è eliminato (`null`). */
export function survivesTurn(outcome: PickOutcome | null): boolean | "pending" {
  if (outcome === null || outcome === "lost") return false;
  return outcome === "pending" ? "pending" : true;
}

/**
 * Perché il percorso non può rientrare, oppure null. Conta il turno in cui è stato eliminato.
 * `pastRebuys` sono i turni di eliminazione dei rebuy già fatti da questo percorso.
 */
export function rebuyProblem(input: {
  pathAlive: boolean;
  excluded: boolean;
  eliminatedTurn: number | null;
  pastRebuys: readonly number[];
  /** Chiusura del turno successivo a quello dell'eliminazione, se è già in calendario. */
  nextDeadline: number | null;
  now: number;
}): string | null {
  if (input.excluded) return "Il percorso è escluso dal torneo.";
  if (input.pathAlive || input.eliminatedTurn === null) return "Il percorso è ancora in gioco.";
  if (input.eliminatedTurn > LAST_REBUY_TURN) return `Dopo il turno ${LAST_REBUY_TURN} non si rientra più.`;
  if (input.eliminatedTurn > FREE_REBUY_UNTIL
    && input.pastRebuys.some((turn) => turn > FREE_REBUY_UNTIL)) {
    return `Dal turno ${FREE_REBUY_UNTIL + 1} al ${LAST_REBUY_TURN} si rientra una volta sola per percorso.`;
  }
  if (input.nextDeadline === null) return "Il turno successivo non è ancora in calendario.";
  if (input.now >= input.nextDeadline) return "È passata la chiusura del turno successivo.";
  return null;
}

/** Iscriversi, aggiungere il secondo percorso e sbloccare il referral: solo prima dell'inizio. */
export function beforeStart(now: number, firstDeadline: number | null) {
  return firstDeadline === null || now < firstDeadline;
}

export function nextPaidSlot(takenSlots: readonly number[]): number | null {
  return PAID_SLOTS.find((slot) => !takenSlots.includes(slot)) ?? null;
}

export function nextReferralSlot(takenSlots: readonly number[]): number | null {
  return REFERRAL_SLOTS.find((slot) => !takenSlots.includes(slot)) ?? null;
}

/**
 * L'invito vale quando un nuovo partecipante preme «Entra nella competizione» prima dell'inizio.
 * Chi si registra e non entra non sblocca niente. I percorsi regalo sono al massimo due: uno per amico.
 */
export function referralUnlocks(input: {
  inviterUserId: string;
  inviteeUserId: string;
  inviteeEnteredAt: number | null;
  firstDeadline: number | null;
  inviterSlots: readonly number[];
}): boolean {
  if (input.inviterUserId === input.inviteeUserId) return false;
  if (input.inviteeEnteredAt === null) return false;
  if (!beforeStart(input.inviteeEnteredAt, input.firstDeadline)) return false;
  return nextReferralSlot(input.inviterSlots) !== null;
}

export type StandingPath = {
  pathId: string;
  userId: string;
  alive: boolean;
  excluded: boolean;
  eliminatedTurn: number | null;
  /** Eliminato ma ancora in tempo e in diritto di rientrare. */
  canRebuy: boolean;
};

export type TournamentVerdict =
  | { state: "running" }
  /** Resta al massimo un giocatore, ma qualcuno può ancora rientrare. */
  | { state: "waiting_rebuys" }
  | { state: "winner"; pathIds: string[] }
  /** Caduti tutti insieme: il montepremi si divide in parti uguali per percorso. */
  | { state: "split"; pathIds: string[] }
  /** Finito il campionato con più giocatori vivi: decide l'admin. */
  | { state: "out_of_turns"; pathIds: string[] };

/** Da chiamare quando un turno è stato risolto. */
export function tournamentVerdict(paths: readonly StandingPath[], noMoreTurns: boolean): TournamentVerdict {
  const inGame = paths.filter((path) => !path.excluded);
  const alive = inGame.filter((path) => path.alive);
  const aliveUsers = new Set(alive.map((path) => path.userId));

  if (aliveUsers.size >= 2) {
    return noMoreTurns ? { state: "out_of_turns", pathIds: alive.map((path) => path.pathId) } : { state: "running" };
  }
  if (inGame.some((path) => !path.alive && path.canRebuy)) return { state: "waiting_rebuys" };
  if (alive.length > 0) return { state: "winner", pathIds: alive.map((path) => path.pathId) };

  const lastTurn = Math.max(0, ...inGame.map((path) => path.eliminatedTurn ?? 0));
  const last = inGame.filter((path) => lastTurn > 0 && path.eliminatedTurn === lastTurn);
  if (last.length === 0) return { state: "running" };
  return last.length === 1
    ? { state: "winner", pathIds: [last[0].pathId] }
    : { state: "split", pathIds: last.map((path) => path.pathId) };
}
