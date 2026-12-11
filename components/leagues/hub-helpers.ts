import { cupSize } from "@/lib/cup";
import { cupWindow } from "@/lib/league-rules";
import type { LeagueRules } from "@/lib/league-rules";
import type { ScoringApply } from "@/lib/scoring-history";
import type { LeagueHubData, PlayerRole } from "@/lib/types";
import { readAction } from "@/lib/feedback";
import { formatNumber } from "@/lib/format-points";

export const BENCH_ROLES: PlayerRole[] = ["GK", "DEF", "MID", "FWD"];
export const ROLE_LETTER: Record<PlayerRole, string> = { GK: "P", DEF: "D", MID: "C", FWD: "A" };

export async function readJson<T>(response: Response): Promise<T> {
  return readAction<T>(response);
}

/**
 * Chiusa la formazione vale solo quella salvata: proposte e modifiche in sospeso non contano.
 * Senza formazione salvata vale quella d'ufficio, la stessa che registrerà il calcolo.
 */
export function savedPick(hub: LeagueHubData): LeagueHubData["lineup"] {
  return hub.lineupOrigin === "saved" || hub.lineupOrigin === "office"
    ? hub.lineup
    : { playerIds: [], benchIds: [], captainId: null, viceId: null };
}

/** «venerdì 4 dicembre alle ore 20:10», ora italiana. */
export function closingTime(deadlineAt: string) {
  return new Intl.DateTimeFormat("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  }).format(new Date(deadlineAt));
}

export function formatPoints(value: number | null) {
  if (value === null) return "—";
  return formatNumber(value);
}

/** Ciò che il pannello dell'admin manda a salvare. */
export type LeagueAdminInput = {
  name: string;
  startMatchday: number;
  endMatchday: number;
  regenerateCode?: boolean;
  rules?: LeagueRules;
  scoringApply?: ScoringApply;
};

/** I punti provvisori della giornata in corso, per il tabellone. */
export function cupLive(hub: LeagueHubData) {
  if (hub.home.phase !== "live" || hub.home.gameweekNumber === null) return null;
  const points = new Map(hub.home.lastRound.flatMap((row) => (row.points == null ? [] : [[row.fantasyTeamId, row.points] as [string, number]])));
  return { matchday: hub.home.gameweekNumber, points };
}

/** Quante squadre della classifica vanno in coppa, per dirlo sotto la tabella. */
export function cupCut(hub: LeagueHubData) {
  const window = cupWindow(hub.league.rules, { from: hub.league.startMatchday, to: hub.league.endMatchday });
  if (!window) return null;
  const size = hub.league.rules.cup.seeds.length
    || cupSize(hub.league.rules.cup.qualifiers, hub.league.participants.length, window.to - window.from + 1);
  return size >= 2 ? { size, from: window.from, to: window.to, seeds: hub.league.rules.cup.seeds } : null;
}
