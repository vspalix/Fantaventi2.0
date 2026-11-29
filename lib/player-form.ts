// Le informazioni per scegliere un calciatore: media, ultimi voti e prossima partita.
// Funzioni pure: le usano il server (lib/server/player-form.ts), le schermate e le verifiche.
import { filedPlayerScore, type PlayerStat, type RulesetDefinition } from "@/lib/engine/calculator";
import type { CatalogPlayer, PlayerRole } from "@/lib/types";

/** Quante giornate si mostrano tra gli ultimi voti. */
export const LAST_ROUNDS = 5;

export type PlayerNumbers = {
  /** Media dei voti pubblicati. */
  average: number | null;
  /** Media dei fantavoti con i bonus di stagione (la lega può cambiarli). */
  fantaAverage: number | null;
  /** Le ultime giornate calcolate, dalla più vecchia: `null` è senza voto. */
  last: (number | null)[];
};

export type NextMatch = {
  opponent: string;
  home: boolean;
  /** Partita rinviata o sospesa. */
  held: boolean;
};

export type PlayerAvailabilityMark = NonNullable<CatalogPlayer["availability"]>;

export type PlayerFormData = {
  /** La giornata a cui si riferiscono partite e indisponibili. */
  matchday: number | null;
  players: Record<string, PlayerNumbers>;
  /** Per codice del club. */
  next: Record<string, NextMatch>;
  availability: Record<string, PlayerAvailabilityMark>;
};

export type FormStat = PlayerStat & { matchday: number };

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function mean(values: number[]) {
  return values.length === 0 ? null : round2(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/** `matchdays` sono le giornate calcolate; `stats` i soli voti ufficiali. */
export function summarizePlayers(
  matchdays: readonly number[],
  stats: readonly FormStat[],
  roles: ReadonlyMap<string, PlayerRole>,
  definition: RulesetDefinition,
): Record<string, PlayerNumbers> {
  const ordered = [...matchdays].sort((left, right) => left - right);
  const counted = new Set(ordered);
  const byPlayer = new Map<string, Map<number, { voto: number; fanta: number }>>();
  for (const stat of stats) {
    // Il 6 politico di una rinviata non è una prestazione: non entra nelle medie.
    if (!counted.has(stat.matchday) || stat.voto === null || stat.postponed) continue;
    const role = roles.get(stat.playerId) ?? stat.role;
    const fanta = filedPlayerScore(stat, role, definition, 1).fantavoto;
    if (fanta === null) continue;
    const weeks = byPlayer.get(stat.playerId) ?? new Map<number, { voto: number; fanta: number }>();
    weeks.set(stat.matchday, { voto: stat.voto, fanta });
    byPlayer.set(stat.playerId, weeks);
  }
  const recent = ordered.slice(-LAST_ROUNDS);
  return Object.fromEntries([...byPlayer].map(([playerId, weeks]) => [playerId, {
    average: mean([...weeks.values()].map((week) => week.voto)),
    fantaAverage: mean([...weeks.values()].map((week) => week.fanta)),
    last: recent.map((matchday) => weeks.get(matchday)?.voto ?? null),
  }]));
}

export type FormMatch = { homeClubId: string; awayClubId: string; held: boolean };

export function nextMatches(matches: readonly FormMatch[], shortNames: ReadonlyMap<string, string>) {
  const next: Record<string, NextMatch> = {};
  for (const match of matches) {
    next[match.homeClubId] = { opponent: shortNames.get(match.awayClubId) ?? "—", home: true, held: match.held };
    next[match.awayClubId] = { opponent: shortNames.get(match.homeClubId) ?? "—", home: false, held: match.held };
  }
  return next;
}

/**
 * Quanto conviene schierare un calciatore, per «Schiera per me»: la fantamedia,
 * con in fondo gli indisponibili e più giù chi è in dubbio o ha la partita rinviata.
 */
export function pickScore(
  player: Pick<CatalogPlayer, "id" | "clubId" | "availability">,
  form: PlayerFormData | null,
) {
  const availability = form?.availability[player.id] ?? player.availability;
  const status = availability?.status;
  if (status === "injured" || status === "suspended") return -100;
  const numbers = form?.players[player.id];
  // Chi non ha mai preso un voto parte sotto la sufficienza.
  let score = numbers?.fantaAverage ?? 5;
  const lately = numbers?.last.slice(-3) ?? [];
  // Chi nelle ultime tre non ha mai preso un voto difficilmente giocherà.
  if (lately.length > 0 && lately.every((vote) => vote === null)) score -= 2;
  if (status === "doubt") score -= 1.5;
  const chance = availability?.playProbability;
  if (chance !== null && chance !== undefined) score += (chance - 50) / 50;
  if (form?.next[player.clubId]?.held) score -= 0.5;
  return score;
}
