import { explainScore, type ScoreAudit } from "@/lib/engine/score-audit";
import { compactFromAudit, type CompactPlayer } from "@/lib/lineups/compact-sheet";
import { weekScoreMode } from "@/lib/league-rules";
import { adjustmentOf } from "@/lib/point-adjustments";
import { projectLiveScore, scoreLineup, type LineupSlotInput, type PlayerStat, type RulesetDefinition } from "@/lib/engine/calculator";
import { loadProvisionalVotes, withProvisionalVotes } from "@/lib/server/provisional-votes";
import type { PlayerRole } from "@/lib/types";
import { getLeagueDetail } from "@/lib/server/leagues";
import { early } from "@/lib/server/early";
import { withReadMemo } from "@/lib/server/read-memo";
import { definitionForLeague } from "@/lib/server/league-settings";
import { BASIC_SLOT_COLUMNS, MISSING_BENCH, SLOT_COLUMNS, slotsInOrder, type EmbeddedSlots } from "@/lib/server/lineup-rows";
import { holdPlayers } from "@/lib/server/held-lineup";
import { heldClubsByWeek } from "@/lib/server/league-scores";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

function one<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

async function openWeekAudit(
  userId: string,
  leagueId: string,
  gameweekId: string,
  access: "owner" | "member" = "owner",
) {
  const league = await getLeagueDetail(userId, leagueId);
  if (access === "owner" && !league.isManager && !league.platformOverride) {
    throw httpError("L'audit è riservato all'admin della lega.", 403);
  }
  const namesByTeam = new Map(league.participants.map((team) => [team.fantasyTeamId, team.teamName]));

  const admin = createAdminSupabase();
  const teamIds = [...namesByTeam.keys()];
  // Tutto ciò che dipende solo da lega e giornata parte subito.
  const weekRead = early(Promise.resolve(admin
    .from("gameweeks")
    .select("id, number, status, season_id")
    .eq("id", gameweekId)
    .eq("season_id", league.seasonId)
    .maybeSingle()));
  const seasonRead = early(Promise.resolve(admin
    .from("seasons")
    .select("rulesets(definition)")
    .eq("id", league.seasonId)
    .single()));
  type LineupRecord = { id: string; fantasy_team_id: string; lineup_slots: EmbeddedSlots };
  const lineupsWith = (slotColumns: string) => readAllChunks<LineupRecord>(teamIds, (ids, from, to) => admin
    .from("lineups")
    .select(`id, fantasy_team_id, lineup_slots(${slotColumns})`)
    .eq("gameweek_id", gameweekId)
    .in("fantasy_team_id", ids)
    .order("id")
    .range(from, to)
    .returns<LineupRecord[]>());
  const readLineups = async () => {
    const extended = await lineupsWith(SLOT_COLUMNS);
    return extended.error && MISSING_BENCH.test(extended.error.message)
      ? lineupsWith(BASIC_SLOT_COLUMNS)
      : extended;
  };
  const lineupsRead = early(readLineups());
  const registrationsRead = early(Promise.resolve(readAllRows((from, to) => admin
    .from("player_registrations")
    .select("player_id, club_id, role, effective_from_gameweek, effective_to_gameweek")
    .eq("season_id", league.seasonId)
    .order("id")
    .range(from, to))));
  const statSelect = "player_id, voto, goals, assists, yellow_cards, red_cards, penalties_scored, penalties_missed, penalties_saved, own_goals, goals_conceded";
  const statsRead = early(Promise.resolve(readAllRows<Record<string, unknown>>((from, to) => admin
    .from("player_gameweek_stats")
    .select(statSelect)
    .eq("gameweek_id", gameweekId)
    .order("id")
    .range(from, to)
    .returns<Record<string, unknown>[]>())));
  const matchesRead = early(Promise.resolve(admin.from("real_matches").select("home_club_id, away_club_id, status").eq("gameweek_id", gameweekId)));
  const heldRead = early(heldClubsByWeek([gameweekId]));
  const storedWith = (columns: string) => readAllChunks<Record<string, unknown>>(teamIds, (ids, from, to) => admin
    .from("team_gameweek_scores")
    .select(columns)
    .eq("gameweek_id", gameweekId)
    .in("fantasy_team_id", ids)
    .order("fantasy_team_id")
    .range(from, to)
    .returns<Record<string, unknown>[]>());
  const readStored = async () => {
    const stored = await storedWith("fantasy_team_id, total, provisional_total, is_live");
    return stored.error && /provisional_total|is_live/i.test(stored.error.message)
      ? storedWith("fantasy_team_id, total")
      : stored;
  };
  const storedRead = early(readStored());

  const week = await weekRead;
  if (week.error) throw new Error(week.error.message);
  if (!week.data) throw httpError("Giornata non trovata in questa stagione.", 404);
  const gameweekNumber = week.data.number as number;
  const official = week.data.status === "scored" || week.data.status === "final";
  if (access === "member" && !official) {
    throw httpError("Il dettaglio si apre quando la giornata è calcolata.", 409);
  }
  const provisionalRead = official ? null : early(loadProvisionalVotes(gameweekId));

  const { data: season, error: seasonError } = await seasonRead;
  if (seasonError) throw new Error(seasonError.message);
  const ruleset = one(season.rulesets as { definition?: RulesetDefinition } | { definition?: RulesetDefinition }[] | null);
  const { rules, definition } = await definitionForLeague(admin, leagueId, (ruleset?.definition ?? {}) as RulesetDefinition, gameweekNumber);

  const lineupQuery = await lineupsRead;
  if (lineupQuery.error) throw new Error(lineupQuery.error.message);
  const lineupRows = lineupQuery.data;
  const slotsByLineup = new Map(lineupRows.map((row) => [row.id, slotsInOrder(row.lineup_slots)]));

  const { data: registrations, error: registrationError } = await registrationsRead;
  if (registrationError) throw new Error(registrationError.message);
  const roles = new Map<string, PlayerRole>();
  const clubs = new Map<string, string>();
  for (const row of registrations) {
    const from = row.effective_from_gameweek as number;
    const until = row.effective_to_gameweek as number | null;
    if (from > gameweekNumber || (until !== null && until < gameweekNumber)) continue;
    roles.set(row.player_id as string, row.role as PlayerRole);
    clubs.set(row.player_id as string, row.club_id as string);
  }

  const plainStats = await statsRead;
  if (plainStats.error) throw new Error(plainStats.error.message);

  type StatRow = {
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
  const stats = new Map<string, PlayerStat>();
  for (const row of plainStats.data as unknown as StatRow[]) {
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

  const matches = await matchesRead;
  const finishedClubs = new Set<string>();
  if (!matches.error) {
    for (const match of matches.data ?? []) {
      if (match.status !== "finished") continue;
      finishedClubs.add(match.home_club_id as string);
      finishedClubs.add(match.away_club_id as string);
    }
  }
  const matchFinished = new Set<string>();
  for (const [playerId, clubId] of clubs) {
    if (finishedClubs.has(clubId)) matchFinished.add(playerId);
  }

  const auditStats = !provisionalRead
    ? stats
    : withProvisionalVotes(stats, await provisionalRead, matchFinished, roles);

  const slotsOf = (lineupId: string): LineupSlotInput[] => (slotsByLineup.get(lineupId) ?? []).map((slot) => ({
    playerId: slot.player_id,
    isCaptain: Boolean(slot.is_captain) && slot.is_starter !== false,
    isVice: Boolean(slot.is_vice_captain) && slot.is_starter !== false,
    role: roles.get(slot.player_id),
    benchOrder: slot.is_starter === false ? Number(slot.slot_order ?? 0) : undefined,
  }));

  const lineupByTeam = new Map(lineupRows.map((row) => [row.fantasy_team_id as string, row.id as string]));
  const mode = official ? "official" as const : "provisional" as const;
  // Partite rinviate o sospese: gli stessi calciatori fermi che usa la classifica.
  const held = (await heldRead).get(gameweekId);
  holdPlayers(auditStats, [...lineupByTeam.values()].flatMap(slotsOf), clubs, held);
  // Le correzioni valgono solo sul calcolo ufficiale.
  const correctionOf = (teamId: string) => (official ? adjustmentOf(rules.pointAdjustments, teamId, gameweekNumber) : { points: 0, reason: "" });
  const totalOf = (teamId: string) => {
    const lineupId = lineupByTeam.get(teamId);
    if (!lineupId) return 0;
    const slots = slotsOf(lineupId);
    const score = mode === "provisional"
      ? projectLiveScore(teamId, gameweekId, slots, auditStats, definition)
      : scoreLineup(teamId, slots, stats, definition);
    return Math.round((score.total + correctionOf(teamId).points) * 100) / 100;
  };
  const totals = teamIds.map((teamId) => ({
    fantasyTeamId: teamId,
    teamName: namesByTeam.get(teamId) ?? "Squadra",
    total: totalOf(teamId),
  }));
  const playerIds = [...new Set([...slotsByLineup.values()].flatMap((slots) => slots.map((slot) => slot.player_id)))];
  const clubIds = [...new Set(playerIds.map((playerId) => clubs.get(playerId)).filter((id): id is string => Boolean(id)))];
  const [listed, listedClubs] = await Promise.all([
    readAllChunks(playerIds, (ids, from, to) => admin
      .from("players")
      .select("id, full_name")
      .in("id", ids)
      .order("id")
      .range(from, to)),
    clubIds.length ? admin.from("clubs").select("id, code").in("id", clubIds) : Promise.resolve(null),
  ]);
  if (listed.error) throw new Error(listed.error.message);
  const names = new Map(listed.data.map((row) => [row.id as string, row.full_name as string]));
  const clubCodes = new Map<string, string>();
  if (listedClubs && !listedClubs.error) {
    const codeById = new Map((listedClubs.data ?? []).map((row) => [row.id as string, row.code as string]));
    for (const playerId of playerIds) {
      const code = codeById.get(clubs.get(playerId) ?? "");
      if (code) clubCodes.set(playerId, code);
    }
  }
  const storedRows = await storedRead;
  if (storedRows.error) throw new Error(storedRows.error.message);
  const storedByTeam = new Map<string, number | null>();
  for (const row of storedRows.data) {
    const saved = row as { fantasy_team_id?: string; total?: number | string | null; provisional_total?: number | string | null; is_live?: boolean };
    const savedNumber = official ? saved.total : saved.is_live ? saved.provisional_total : null;
    storedByTeam.set(saved.fantasy_team_id ?? "", savedNumber == null || !Number.isFinite(Number(savedNumber)) ? null : Number(savedNumber));
  }
  const phaseMode = weekScoreMode(rules, gameweekNumber);
  const ranking = phaseMode === "head_to_head" ? "head_to_head" as const : "sum" as const;
  const goalBands = ranking === "sum" ? [] : rules.goalBands;
  const explainTeam = (teamId: string) => {
    const slots = slotsOf(lineupByTeam.get(teamId) ?? "");
    const mine = new Set(slots.map((slot) => slot.playerId));
    return explainScore({
      fantasyTeamId: teamId,
      teamName: namesByTeam.get(teamId) ?? "Squadra",
      gameweekNumber,
      slots,
      stats: mode === "provisional" ? auditStats : stats,
      definition,
      names: new Map([...names].filter(([id]) => mine.has(id))),
      clubs: new Map([...clubCodes].filter(([id]) => mine.has(id))),
      mode,
      matchFinished,
      ranking,
      cup: phaseMode === "knockout",
      goalBands,
      calendar: rules.h2h,
      totals,
      storedTotal: storedByTeam.get(teamId) ?? null,
      correction: correctionOf(teamId),
    });
  };
  return { namesByTeam, lineupByTeam, explainTeam };
}

export function loadScoreAudit(
  userId: string,
  leagueId: string,
  gameweekId: string,
  fantasyTeamId: string,
  access: "owner" | "member" = "owner",
): Promise<ScoreAudit> {
  return withReadMemo(() => buildScoreAudit(userId, leagueId, gameweekId, fantasyTeamId, access));
}

async function buildScoreAudit(
  userId: string,
  leagueId: string,
  gameweekId: string,
  fantasyTeamId: string,
  access: "owner" | "member",
): Promise<ScoreAudit> {
  const opened = await openWeekAudit(userId, leagueId, gameweekId, access);
  if (!opened.namesByTeam.has(fantasyTeamId)) throw httpError("Squadra non trovata in questa lega.", 404);
  if (!opened.lineupByTeam.has(fantasyTeamId)) throw httpError("Questa squadra non ha una formazione per la giornata.", 404);
  return opened.explainTeam(fantasyTeamId);
}

export type CompactSheet = {
  fantasyTeamId: string;
  total: number;
  starters: CompactPlayer[];
  bench: CompactPlayer[];
  bonuses: {
    captain: number;
    fairPlay: number;
    defense: number;
    defenseOn: boolean;
    correction: number;
  };
};

export function loadCompactSheets(userId: string, leagueId: string, gameweekId: string): Promise<CompactSheet[]> {
  return withReadMemo(() => buildCompactSheets(userId, leagueId, gameweekId));
}

async function buildCompactSheets(userId: string, leagueId: string, gameweekId: string): Promise<CompactSheet[]> {
  const opened = await openWeekAudit(userId, leagueId, gameweekId, "member");
  const sheets: CompactSheet[] = [];
  for (const teamId of opened.lineupByTeam.keys()) {
    const audit = opened.explainTeam(teamId);
    const rows = compactFromAudit(audit.players);
    sheets.push({
      fantasyTeamId: teamId,
      total: audit.sum.total,
      starters: rows.starters,
      bench: rows.bench,
      bonuses: {
        captain: audit.sum.captain,
        fairPlay: audit.sum.fairPlay,
        defense: audit.sum.defense,
        defenseOn: audit.modifiers.defense.enabled,
        correction: audit.sum.correction,
      },
    });
  }
  return sheets;
}
