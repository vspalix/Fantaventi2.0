import { scoreLineup, type LineupSlotInput, type PlayerStat, type RulesetDefinition } from "@/lib/engine/calculator";
import { holdPlayers, isHeldMatch } from "@/lib/server/held-lineup";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { applyAdjustments } from "@/lib/point-adjustments";
import { waitingWeek } from "@/lib/late-entry";
import { early } from "@/lib/server/early";
import { leagueDefinitions, readLeagueSettings } from "@/lib/server/league-settings";
import { BASIC_SLOT_COLUMNS, MISSING_BENCH, SLOT_COLUMNS, slotsInOrder, type EmbeddedSlots } from "@/lib/server/lineup-rows";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import type { PlayerRole } from "@/lib/types";

/** La prima giornata schierata da ogni squadra e le giornate coperte, tra quelle indicate. */
export async function leagueEntries(teamIds: string[], gameweeks: { id: string; number: number }[]) {
  const entryByTeam = new Map<string, number>();
  const fielded = new Set<string>();
  if (teamIds.length === 0 || gameweeks.length === 0) return { entryByTeam, fielded };
  const admin = createAdminSupabase();
  const numberById = new Map(gameweeks.map((week) => [week.id, week.number]));
  const { data, error } = await readAllChunks(teamIds, (ids, from, to) => admin
    .from("lineups")
    .select("fantasy_team_id, gameweek_id")
    .in("fantasy_team_id", ids)
    .in("gameweek_id", [...numberById.keys()])
    .order("id")
    .range(from, to));
  if (error) throw new Error(error.message);
  for (const row of data) {
    const teamId = row.fantasy_team_id as string;
    const number = numberById.get(row.gameweek_id as string);
    if (number === undefined) continue;
    fielded.add(`${teamId}:${row.gameweek_id as string}`);
    const current = entryByTeam.get(teamId);
    if (current === undefined || number < current) entryByTeam.set(teamId, number);
  }
  return { entryByTeam, fielded };
}

/** Per chi non ha ancora schierato: da quale giornata gioca (vedi `waitingWeek`). */
export async function waitingEntries(
  teamIds: string[],
  entryByTeam: ReadonlyMap<string, number>,
  gameweeks: { number: number; deadlineAt: string }[],
  startMatchday: number,
  now = Date.now(),
) {
  const waiting = new Map<string, number>();
  const missing = teamIds.filter((teamId) => !entryByTeam.has(teamId));
  if (missing.length === 0 || gameweeks.length === 0) return waiting;
  const { data, error } = await readAllChunks(missing, (ids, from, to) => createAdminSupabase()
    .from("roster_stints")
    .select("fantasy_team_id, active_from_gameweek, active_until_gameweek")
    .in("fantasy_team_id", ids)
    .order("id")
    .range(from, to));
  if (error) throw new Error(error.message);
  const numbers = gameweeks.map((week) => week.number);
  const open = gameweeks.filter((week) => new Date(week.deadlineAt).getTime() > now).map((week) => week.number);
  const nextOpen = open.length > 0 ? Math.min(...open) : Math.max(...numbers) + 1;
  for (const teamId of missing) {
    // Le righe di rosa finite prima dell'inizio della lega non contano.
    const starts = data
      .filter((row) => row.fantasy_team_id === teamId
        && (row.active_until_gameweek === null || Number(row.active_until_gameweek) >= startMatchday))
      .map((row) => Number(row.active_from_gameweek));
    const week = waitingWeek(starts.length > 0 ? Math.min(...starts) : null, nextOpen, startMatchday);
    if (week !== null) waiting.set(teamId, week);
  }
  return waiting;
}

/** Le voci speciali di una formazione calcolata con le regole della lega. */
export type ScoreParts = { captain: number; defense: number; fairPlay: number };

export async function fantasyPointsForLeague(
  leagueId: string,
  seasonId: string,
  teamIds: string[],
  gameweeks: { id: string; number: number }[],
  /** Se passata, si riempie con le voci speciali (chiave `squadra:giornata`). */
  parts?: Map<string, ScoreParts>,
  /** Se passata, si riempie con le formazioni esistenti (chiave `squadra:giornata`) e se sono d'ufficio. */
  filed?: Map<string, { office: boolean }>,
) {
  if (teamIds.length === 0 || gameweeks.length === 0) return new Map<string, number>();
  const admin = createAdminSupabase();
  const gameweekIds = gameweeks.map((week) => week.id);
  const numberById = new Map(gameweeks.map((week) => [week.id, week.number]));
  // Regole, formazioni, ruoli e rinvii non dipendono tra loro: partono insieme.
  const definitionsRead = early(Promise.all([
    admin.from("seasons").select("rulesets(definition)").eq("id", seasonId).single(),
    readLeagueSettings(admin, leagueId),
  ]).then(([{ data: season, error: seasonError }, settings]) => {
    if (seasonError) throw new Error(seasonError.message);
    const ruleset = Array.isArray(season.rulesets) ? season.rulesets[0] : season.rulesets;
    return leagueDefinitions(admin, leagueId, (ruleset?.definition ?? {}) as RulesetDefinition, settings);
  }));
  // Una stagione supera il limite di una sola richiesta. Le righe arrivano insieme alla loro formazione.
  type LineupRecord = { id: string; fantasy_team_id: string; gameweek_id: string; origin?: string; lineup_slots: EmbeddedSlots };
  const lineupsWith = (withOrigin: boolean, slotColumns: string) => readAllChunks<LineupRecord>(teamIds, (ids, from, to) => admin
    .from("lineups")
    .select(`id, fantasy_team_id, gameweek_id${withOrigin ? ", origin" : ""}, lineup_slots(${slotColumns})`)
    .in("fantasy_team_id", ids)
    .in("gameweek_id", gameweekIds)
    .order("id")
    .range(from, to)
    .returns<LineupRecord[]>());
  const readLineups = async () => {
    let slotColumns = SLOT_COLUMNS;
    let lineupQuery = await lineupsWith(true, slotColumns);
    if (lineupQuery.error && MISSING_BENCH.test(lineupQuery.error.message)) {
      slotColumns = BASIC_SLOT_COLUMNS;
      lineupQuery = await lineupsWith(true, slotColumns);
    }
    if (lineupQuery.error && /origin|schema cache|could not find/i.test(lineupQuery.error.message)) {
      lineupQuery = await lineupsWith(false, slotColumns);
    }
    if (lineupQuery.error) throw new Error(lineupQuery.error.message);
    return lineupQuery.data.map((row) => ({ ...row, lineup_slots: slotsInOrder(row.lineup_slots) }));
  };
  const lineupsRead = early(readLineups());
  const registrationsRead = early(Promise.resolve(readAllRows((from, to) => admin
    .from("player_registrations")
    .select("player_id, club_id, role, effective_from_gameweek, effective_to_gameweek")
    .eq("season_id", seasonId)
    .order("id")
    .range(from, to))));
  const heldRead = early(heldClubsByWeek(gameweekIds));

  const { rules, at } = await definitionsRead;
  const lineupRows = await lineupsRead;

  // Servono solo i voti di chi è in una formazione della lega: tutto il listone peserebbe a ogni visita.
  const fieldedIds = [...new Set(lineupRows.flatMap((row) => row.lineup_slots.map((slot) => slot.player_id)))];
  const { data: statRows, error: statError } = await readAllChunks(fieldedIds, (ids, from, to) => admin
    .from("player_gameweek_stats")
    .select("gameweek_id, player_id, voto, goals, assists, yellow_cards, red_cards, penalties_scored, penalties_missed, penalties_saved, own_goals, goals_conceded")
    .in("gameweek_id", gameweekIds)
    .in("player_id", ids)
    .order("id")
    .range(from, to));
  if (statError) throw new Error(statError.message);

  const { data: registrations, error: registrationError } = await registrationsRead;
  if (registrationError) throw new Error(registrationError.message);

  const heldByWeek = await heldRead;
  type RegistrationRow = {
    player_id: string;
    club_id: string;
    role: PlayerRole;
    effective_from_gameweek: number;
    effective_to_gameweek: number | null;
  };
  const registrationRows = (registrations ?? []) as RegistrationRow[];
  const roleCache = new Map<number, { roles: Map<string, PlayerRole>; clubs: Map<string, string> }>();
  function rosterAt(number: number) {
    const cached = roleCache.get(number);
    if (cached) return cached;
    const roles = new Map<string, PlayerRole>();
    const clubs = new Map<string, string>();
    for (const row of registrationRows) {
      const from = Number(row.effective_from_gameweek);
      const until = row.effective_to_gameweek == null ? null : Number(row.effective_to_gameweek);
      if (from > number || (until !== null && until < number)) continue;
      roles.set(row.player_id, row.role);
      clubs.set(row.player_id, row.club_id);
    }
    const built = { roles, clubs };
    roleCache.set(number, built);
    return built;
  }

  type StatRow = {
    gameweek_id: string;
    player_id: string;
    voto: number | string | null;
    goals: number | null;
    assists: number | null;
    yellow_cards: number | null;
    red_cards: number | null;
    penalties_scored: number | null;
    penalties_missed: number | null;
    penalties_saved: number | null;
    own_goals: number | null;
    goals_conceded: number | null;
  };
  const statsByWeek = new Map<string, StatRow[]>();
  for (const row of (statRows ?? []) as StatRow[]) {
    const list = statsByWeek.get(row.gameweek_id) ?? [];
    list.push(row);
    statsByWeek.set(row.gameweek_id, list);
  }

  /** I voti di una giornata, preparati una volta per tutte le squadre. */
  const weekStats = new Map<string, Map<string, PlayerStat>>();
  function statsOf(gameweekId: string, roles: Map<string, PlayerRole>) {
    const cached = weekStats.get(gameweekId);
    if (cached) return cached;
    const stats = new Map<string, PlayerStat>();
    for (const row of statsByWeek.get(gameweekId) ?? []) {
      const playerId = row.player_id;
      stats.set(playerId, {
        playerId,
        role: roles.get(playerId) ?? "MID",
        voto: row.voto == null ? null : Number(row.voto),
        goals: Number(row.goals ?? 0),
        assists: Number(row.assists ?? 0),
        yellowCards: Number(row.yellow_cards ?? 0),
        redCards: Number(row.red_cards ?? 0),
        penaltiesScored: Number(row.penalties_scored ?? 0),
        penaltiesMissed: Number(row.penalties_missed ?? 0),
        penaltiesSaved: Number(row.penalties_saved ?? 0),
        ownGoals: Number(row.own_goals ?? 0),
        goalsConceded: Number(row.goals_conceded ?? 0),
      });
    }
    weekStats.set(gameweekId, stats);
    return stats;
  }

  const points = new Map<string, number>();
  for (const lineup of lineupRows) {
    const gameweekId = lineup.gameweek_id as string;
    const number = numberById.get(gameweekId);
    if (number === undefined) continue;
    const { roles, clubs: clubByPlayer } = rosterAt(number);
    const definition = at(number);
    let stats = statsOf(gameweekId, roles);
    const slots: LineupSlotInput[] = lineup.lineup_slots.map((slot) => ({
      playerId: slot.player_id,
      isCaptain: Boolean(slot.is_captain) && slot.is_starter !== false,
      isVice: Boolean(slot.is_vice_captain) && slot.is_starter !== false,
      role: roles.get(slot.player_id),
      benchOrder: slot.is_starter === false ? Number(slot.slot_order ?? 0) : undefined,
    }));
    const held = heldByWeek.get(gameweekId);
    // Le partite rinviate cambiano solo le righe di questa formazione: si lavora su una copia.
    if (held && held.size > 0) stats = new Map(stats);
    holdPlayers(stats, slots, clubByPlayer, held);
    const score = scoreLineup(lineup.fantasy_team_id as string, slots, stats, definition);
    const officePenalty = rules.missedLineup === "penalty" && (lineup as { origin?: string }).origin === "office";
    const key = `${lineup.fantasy_team_id as string}:${gameweekId}`;
    filed?.set(key, { office: lineup.origin === "office" });
    points.set(key, officePenalty ? rules.missedLineupPenalty : score.total);
    // Chi prende la penalità non ha capitano, difesa né fair play in quella giornata.
    if (!officePenalty) parts?.set(key, { captain: score.captainModifier, defense: score.defenseModifier, fairPlay: score.fairPlay });
  }
  if (rules.missedLineup === "penalty") {
    for (const teamId of teamIds) {
      for (const week of gameweeks) {
        const key = `${teamId}:${week.id}`;
        if (!points.has(key)) points.set(key, rules.missedLineupPenalty);
      }
    }
  }
  // Per ultime le correzioni dell'admin: valgono sopra qualunque calcolo.
  return applyAdjustments(points, rules.pointAdjustments, gameweeks);
}

export async function heldClubsByWeek(gameweekIds: string[]) {
  const map = new Map<string, Set<string>>();
  if (gameweekIds.length === 0) return map;
  const admin = createAdminSupabase();
  const withHold = await admin
    .from("real_matches")
    .select("gameweek_id, home_club_id, away_club_id, postponed, hold_status")
    .in("gameweek_id", gameweekIds);
  const plain = withHold.error && /hold_status|schema cache|could not find/i.test(withHold.error.message)
    ? await admin.from("real_matches").select("gameweek_id, home_club_id, away_club_id, postponed").in("gameweek_id", gameweekIds)
    : withHold;
  if (plain.error) return map;
  for (const row of plain.data ?? []) {
    if (!isHeldMatch(row)) continue;
    const weekId = row.gameweek_id as string;
    const clubs = map.get(weekId) ?? new Set<string>();
    clubs.add(row.home_club_id as string);
    clubs.add(row.away_club_id as string);
    map.set(weekId, clubs);
  }
  return map;
}
