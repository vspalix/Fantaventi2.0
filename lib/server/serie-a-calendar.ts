import { early } from "@/lib/server/early";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CalendarRivals } from "@/lib/calendar-rivals";
import { assertSeasonAccess } from "@/lib/server/season-access";
import { getCurrentSeason, loadCatalog } from "@/lib/server/catalog";
import { reportError } from "@/lib/server/error-report";
import { PROVISIONAL_SOURCE, readScores } from "@/lib/server/provisional-votes";
import { listLeaguesForUser } from "@/lib/server/leagues";
import { processGameweekLifecycle } from "@/lib/server/gameweek-lifecycle";
import { schemaHint } from "@/lib/server/live-score";
import { leagueTeamIds } from "@/lib/server/league-members";
import { readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { CatalogPlayer, PlayerRole } from "@/lib/types";

export type CalendarFixture = {
  home: string;
  away: string;
  kickoff: string;
  timeKnown?: boolean;
  homeGoals?: number | null;
  awayGoals?: number | null;
};

export type CalendarRound = {
  number: number;
  fixtures: CalendarFixture[];
};

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

export function deadlineFromKickoff(kickoff: Date) {
  return new Date(kickoff.getTime() - 60 * 1000);
}

export function bundledSerieACalendar() {
  const file = path.join(process.cwd(), "data", "serie-a-2026-27.json");
  return parseCalendarPayload(JSON.parse(readFileSync(file, "utf8")));
}

export function parseCalendarPayload(value: unknown): CalendarRound[] {
  const record = value && typeof value === "object" ? value as { rounds?: unknown } : null;
  const rounds = Array.isArray(value) ? value : record?.rounds;
  if (!Array.isArray(rounds) || rounds.length === 0) {
    throw httpError("Il calendario non contiene giornate.", 400);
  }
  return rounds.map((round, index) => {
    const item = round as { number?: unknown; fixtures?: unknown };
    const number = Number(item.number);
    if (!Number.isInteger(number) || number < 1) {
      throw httpError(`La giornata in posizione ${index + 1} non ha un numero valido.`, 400);
    }
    if (!Array.isArray(item.fixtures) || item.fixtures.length === 0) {
      throw httpError(`La giornata ${number} non ha partite.`, 400);
    }
    const fixtures = item.fixtures.map((fixture) => {
      const match = fixture as { home?: unknown; away?: unknown; kickoff?: unknown; timeKnown?: unknown };
      const home = String(match.home ?? "").trim().toLowerCase();
      const away = String(match.away ?? "").trim().toLowerCase();
      const kickoff = String(match.kickoff ?? "");
      if (!home || !away || home === away || Number.isNaN(new Date(kickoff).getTime())) {
        throw httpError(`Partita non valida in giornata ${number}.`, 400);
      }
      return { home, away, kickoff: new Date(kickoff).toISOString(), timeKnown: match.timeKnown === true };
    });
    return { number, fixtures };
  });
}

async function assertSeasonOwner(admin: ReturnType<typeof createAdminSupabase>, userId: string, seasonId: string) {
  await assertSeasonAccess(admin, userId, seasonId, "Solo il proprietario di una lega di questa stagione può gestire il calendario.");
}

export async function importSerieACalendar(
  userId: string,
  rounds: CalendarRound[],
  source: "bundled" | "payload" = "payload",
) {
  const admin = createAdminSupabase();
  const season = await getCurrentSeason(admin);
  await assertSeasonOwner(admin, userId, season.id);
  if (source === "bundled" && season.competitionCode !== "serie_a") {
    throw httpError("Il calendario incluso è della Serie A. Seleziona quella competizione, oppure invia i turni della competizione attiva.", 409);
  }

  const codes = [...new Set(rounds.flatMap((round) => round.fixtures.flatMap((fixture) => [fixture.home, fixture.away])))];
  const { data: clubs, error: clubError } = await admin
    .from("clubs")
    .select("id, code")
    .eq("competition_id", season.competitionId)
    .in("code", codes);
  if (clubError) throw new Error(clubError.message);
  const clubIds = new Map((clubs ?? []).map((club) => [club.code as string, club.id as string]));
  const missingClubs = codes.filter((code) => !clubIds.has(code));
  if (missingClubs.length) {
    throw httpError(`Club assenti nel listone squadre: ${missingClubs.join(", ")}.`, 409);
  }

  const numbers = [...new Set(rounds.map((round) => round.number))];
  const { data: weeks, error: weekError } = await admin
    .from("gameweeks")
    .select("id, number, status")
    .eq("season_id", season.id)
    .in("number", numbers);
  if (weekError) throw new Error(weekError.message);
  const gameweeks = new Map((weeks ?? []).map((week) => [week.number as number, week]));
  const missingWeeks = numbers.filter((number) => !gameweeks.has(number));
  if (missingWeeks.length) {
    throw httpError(`Mancano le giornate ${missingWeeks.join(", ")}. Genera i turni di questa stagione con generate_season_calendar.`, 409);
  }

  const weekIds = [...gameweeks.values()].map((week) => week.id as string);
  const { data: current, error: currentError } = await admin
    .from("real_matches")
    .select("id, gameweek_id, home_club_id, away_club_id")
    .in("gameweek_id", weekIds);
  if (currentError) throw new Error(schemaHint(currentError.message));
  const existing = new Map((current ?? []).map((row) => [
    `${row.gameweek_id}:${row.home_club_id}:${row.away_club_id}`,
    row.id as string,
  ]));

  const rows = rounds.flatMap((round) => {
    const gameweek = gameweeks.get(round.number);
    if (!gameweek) return [];
    return round.fixtures.map((fixture) => {
      const homeId = clubIds.get(fixture.home) as string;
      const awayId = clubIds.get(fixture.away) as string;
      const key = `${gameweek.id}:${homeId}:${awayId}`;
      return {
        id: existing.get(key) ?? randomUUID(),
        gameweek_id: gameweek.id as string,
        home_club_id: homeId,
        away_club_id: awayId,
        kickoff_at: fixture.kickoff,
      };
    });
  });

  let written = 0;
  for (let index = 0; index < rows.length; index += 80) {
    const { error } = await admin
      .from("real_matches")
      .upsert(rows.slice(index, index + 80), { onConflict: "gameweek_id,home_club_id,away_club_id" });
    if (error) throw new Error(schemaHint(error.message));
    written += Math.min(80, rows.length - index);
  }

  const overrides = await admin.from("gameweek_overrides").select("gameweek_id, deadline_at").in("gameweek_id", weekIds);
  const manual = new Set<string>();
  if (!overrides.error) {
    for (const row of overrides.data ?? []) {
      if (row.deadline_at) manual.add(row.gameweek_id as string);
    }
  } else if (!/gameweek_overrides|schema cache|could not find/i.test(overrides.error.message)) {
    throw new Error(overrides.error.message);
  }

  let deadlines = 0;
  for (const round of rounds) {
    const gameweek = gameweeks.get(round.number);
    if (!gameweek || gameweek.status !== "scheduled" || manual.has(gameweek.id as string)) continue;
    const first = round.fixtures.reduce((earliest, fixture) => {
      const time = new Date(fixture.kickoff).getTime();
      return time < earliest ? time : earliest;
    }, Number.POSITIVE_INFINITY);
    if (!Number.isFinite(first)) continue;
    const { error } = await admin
      .from("gameweeks")
      .update({ deadline_at: deadlineFromKickoff(new Date(first)).toISOString() })
      .eq("id", gameweek.id)
      .eq("status", "scheduled");
    if (error) throw new Error(error.message);
    deadlines += 1;
  }

  const lifecycle = await processGameweekLifecycle();
  const timed = rounds.reduce((sum, round) => sum + round.fixtures.filter((fixture) => fixture.timeKnown).length, 0);
  return {
    seasonCode: season.code as string,
    rounds: rounds.length,
    fixtures: written,
    deadlines,
    kickoffsWithPublishedTime: timed,
    lifecycle,
  };
}

export async function listGameweekMatches(userId: string, gameweekId: string) {
  const admin = createAdminSupabase();
  const { data: gameweek, error: gameweekError } = await admin
    .from("gameweeks")
    .select("id, number, status, season_id, deadline_at")
    .eq("id", gameweekId)
    .maybeSingle();
  if (gameweekError) throw new Error(gameweekError.message);
  if (!gameweek) throw httpError("Giornata non trovata.", 404);
  await assertSeasonOwner(admin, userId, gameweek.season_id as string);

  const withScores = await admin
    .from("real_matches")
    .select("id, kickoff_at, status, home_club_id, away_club_id, kickoff_locked, home_goals, away_goals")
    .eq("gameweek_id", gameweekId)
    .order("kickoff_at");
  const withLock = withScores.error && /home_goals|away_goals/i.test(withScores.error.message)
    ? await admin
      .from("real_matches")
      .select("id, kickoff_at, status, home_club_id, away_club_id, kickoff_locked")
      .eq("gameweek_id", gameweekId)
      .order("kickoff_at")
    : withScores;
  const listed = withLock.error && /kickoff_locked/i.test(withLock.error.message)
    ? await admin
      .from("real_matches")
      .select("id, kickoff_at, status, home_club_id, away_club_id")
      .eq("gameweek_id", gameweekId)
      .order("kickoff_at")
    : withLock;
  const { data, error } = listed;
  if (error) {
    if (/real_matches|schema cache|could not find/i.test(error.message)) {
      return {
        gameweekNumber: gameweek.number as number,
        gameweekStatus: gameweek.status as string,
        deadlineAt: gameweek.deadline_at as string,
        matches: [],
      };
    }
    throw new Error(error.message);
  }
  const clubIds = [...new Set((data ?? []).flatMap((row) => [row.home_club_id as string, row.away_club_id as string]))];
  const names = new Map<string, string>();
  const fullNames = new Map<string, string>();
  if (clubIds.length) {
    const clubs = await admin.from("clubs").select("id, code").in("id", clubIds);
    if (clubs.error) throw new Error(clubs.error.message);
    for (const club of clubs.data ?? []) names.set(club.id as string, (club.code as string).toUpperCase());
    const shorts = await admin.from("club_translations").select("club_id, short_name, name").eq("locale", "it").in("club_id", clubIds);
    if (!shorts.error) {
      for (const row of shorts.data ?? []) {
        names.set(row.club_id as string, row.short_name as string);
        if (row.name) fullNames.set(row.club_id as string, row.name as string);
      }
    }
  }
  // I gol provvisori (letti con i voti in diretta) finché la partita non ha il risultato ufficiale:
  // gli stessi che vedono i giocatori di Survivor.
  const [withHold, readings] = await Promise.all([
    admin.from("real_matches").select("id, postponed, hold_status").eq("gameweek_id", gameweekId),
    admin.from("vote_imports").select("source_note").eq("gameweek_id", gameweekId).eq("source", PROVISIONAL_SOURCE),
  ]);
  if (readings.error) void reportError("Admin: gol provvisori della giornata", new Error(readings.error.message));
  const liveGoals = new Map((readings.data ?? []).flatMap((row) => Object.entries(readScores(row.source_note as string | null))));
  const flags = withHold.error && /hold_status|schema cache|could not find/i.test(withHold.error.message)
    ? await admin.from("real_matches").select("id, postponed").eq("gameweek_id", gameweekId)
    : withHold;
  const postponedIds = new Set<string>();
  const holdById = new Map<string, "none" | "postponed" | "suspended">();
  if (!flags.error) {
    for (const item of flags.data ?? []) {
      const row = item as { id: string; postponed?: boolean | null; hold_status?: string | null };
      const hold = row.hold_status === "postponed" || row.hold_status === "suspended"
        ? row.hold_status
        : row.postponed ? "postponed" as const : "none" as const;
      holdById.set(row.id as string, hold);
      if (hold !== "none") postponedIds.add(row.id as string);
    }
  }
  return {
    gameweekNumber: gameweek.number as number,
    gameweekStatus: gameweek.status as string,
    deadlineAt: gameweek.deadline_at as string,
    matches: (data ?? []).map((row) => ({
      id: row.id as string,
      home: names.get(row.home_club_id as string) ?? "casa",
      homeName: fullNames.get(row.home_club_id as string) ?? names.get(row.home_club_id as string) ?? "casa",
      awayName: fullNames.get(row.away_club_id as string) ?? names.get(row.away_club_id as string) ?? "ospiti",
      away: names.get(row.away_club_id as string) ?? "trasferta",
      kickoffAt: row.kickoff_at as string,
      status: row.status as string,
      postponed: postponedIds.has(row.id as string),
      hold: holdById.get(row.id as string) ?? "none",
      homeClubId: row.home_club_id as string,
      awayClubId: row.away_club_id as string,
      kickoffLocked: Boolean((row as { kickoff_locked?: boolean }).kickoff_locked),
      homeGoals: goalOf((row as { home_goals?: number | null }).home_goals) ?? liveGoals.get(row.id as string)?.[0] ?? null,
      awayGoals: goalOf((row as { away_goals?: number | null }).away_goals) ?? liveGoals.get(row.id as string)?.[1] ?? null,
    })),
  };
}

function goalOf(value: number | null | undefined) {
  return value === null || value === undefined ? null : Number(value);
}

function goalPair(homeGoals: number | null | undefined, awayGoals: number | null | undefined) {
  if (homeGoals === null || homeGoals === undefined) {
    if (awayGoals === null || awayGoals === undefined) return { home_goals: null, away_goals: null };
  }
  const home = Number(homeGoals);
  const away = Number(awayGoals);
  if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0) {
    throw httpError("Il risultato è fatto da due numeri interi, casa e trasferta.", 400);
  }
  return { home_goals: home, away_goals: away };
}

export async function setMatchResult(
  userId: string,
  input: {
    matchId?: string;
    gameweekId?: string;
    status: "scheduled" | "finished";
    homeGoals?: number | null;
    awayGoals?: number | null;
  },
) {
  if (input.status !== "scheduled" && input.status !== "finished") {
    throw httpError("Lo stato della partita è in programma oppure finita.", 400);
  }
  const admin = createAdminSupabase();
  const goals = input.status === "scheduled"
    ? { home_goals: null, away_goals: null }
    : goalPair(input.homeGoals, input.awayGoals);

  if (input.matchId) {
    const listed = await admin.from("real_matches").select("id, gameweek_id").eq("id", input.matchId).maybeSingle();
    if (listed.error) throw new Error(schemaHint(listed.error.message));
    if (!listed.data) throw httpError("Partita non trovata.", 404);
    const gameweek = await admin.from("gameweeks").select("season_id").eq("id", listed.data.gameweek_id).maybeSingle();
    if (gameweek.error) throw new Error(gameweek.error.message);
    if (!gameweek.data) throw httpError("Giornata non trovata.", 404);
    await assertMatchOwner(admin, userId, gameweek.data.season_id as string);
    await writeMatchPatch(admin, input.matchId, input.status, goals);
    return { updated: 1 };
  }

  if (!input.gameweekId) throw httpError("Indica la partita o la giornata.", 400);
  const gameweek = await admin.from("gameweeks").select("id, season_id").eq("id", input.gameweekId).maybeSingle();
  if (gameweek.error) throw new Error(gameweek.error.message);
  if (!gameweek.data) throw httpError("Giornata non trovata.", 404);
  await assertMatchOwner(admin, userId, gameweek.data.season_id as string);
  const patch = input.status === "scheduled"
    ? { status: input.status, home_goals: null, away_goals: null }
    : { status: input.status };
  let update = await admin.from("real_matches").update(patch).eq("gameweek_id", input.gameweekId).select("id");
  if (update.error && /home_goals|away_goals/i.test(update.error.message)) {
    update = await admin.from("real_matches").update({ status: input.status }).eq("gameweek_id", input.gameweekId).select("id");
  }
  if (update.error) throw new Error(schemaHint(update.error.message));
  return { updated: update.data?.length ?? 0 };
}

async function assertMatchOwner(admin: ReturnType<typeof createAdminSupabase>, userId: string, seasonId: string) {
  await assertSeasonAccess(admin, userId, seasonId, "Solo chi ha creato una lega di questa stagione può segnare le partite.");
}

async function writeMatchPatch(
  admin: ReturnType<typeof createAdminSupabase>,
  matchId: string,
  status: "scheduled" | "finished",
  goals: { home_goals: number | null; away_goals: number | null },
) {
  let update = await admin.from("real_matches").update({ status, ...goals }).eq("id", matchId);
  if (update.error && /home_goals|away_goals/i.test(update.error.message)) {
    update = await admin.from("real_matches").update({ status }).eq("id", matchId);
  }
  if (update.error) throw new Error(schemaHint(update.error.message));
}

export type SerieAMatch = {
  id: string;
  /** Nome breve, usato per lo stemma. */
  home: string;
  away: string;
  homeName: string;
  awayName: string;
  homeClubId: string;
  awayClubId: string;
  kickoffAt: string;
  homeGoals: number | null;
  awayGoals: number | null;
};

export type SerieARound = {
  number: number;
  status: string;
  matches: SerieAMatch[];
};

export type MyCalendarPlayers = {
  leagueName: string;
  players: { id: string; name: string; role: PlayerRole; clubId: string; from: number; until: number | null }[];
  /** Per giornata, i titolari della formazione salvata. Senza formazione la giornata non c'è. */
  starters: Record<number, string[]>;
  /** Le rose degli avversari nella stessa lega. Null se non ce ne sono o non si leggono. */
  rivals: CalendarRivals | null;
};

/**
 * I calciatori della propria squadra nella lega scelta, per segnarli sulle partite.
 * È un di più: se non si leggono, il calendario si vede lo stesso.
 */
export async function loadMyCalendarPlayers(userId: string, focusLeagueId: string | null): Promise<MyCalendarPlayers | null> {
  try {
    const leagues = await listLeaguesForUser(userId);
    const league = leagues.find((item) => item.id === focusLeagueId) ?? leagues[0];
    if (!league?.teamId) return null;
    const admin = createAdminSupabase();
    const season = await getCurrentSeason(admin);
    const catalogRead = loadCatalog(season.id);
    const [catalog, stints, starters, rivals] = await Promise.all([
      catalogRead,
      admin
        .from("roster_stints")
        .select("player_id, active_from_gameweek, active_until_gameweek")
        .eq("fantasy_team_id", league.teamId),
      loadStartersByRound(season.id, league.teamId),
      loadRivalRosters(league.id, league.teamId, catalogRead.then((loaded) => loaded.players)),
    ]);
    if (stints.error) throw new Error(stints.error.message);
    const byId = new Map(catalog.players.map((player) => [player.id, player]));
    const players = (stints.data ?? []).flatMap((stint) => {
      const player = byId.get(stint.player_id as string);
      if (!player) return [];
      return [{
        id: player.id,
        name: player.fullName,
        role: player.role,
        clubId: player.clubId,
        from: Number(stint.active_from_gameweek),
        until: stint.active_until_gameweek == null ? null : Number(stint.active_until_gameweek),
      }];
    });
    return { leagueName: league.name, players, starters, rivals };
  } catch (error) {
    void reportError("Schermata Calendario: calciatori della squadra", error);
    return null;
  }
}

/**
 * Le rose delle altre squadre della lega, senza dire di chi sono: servono per il più scelto.
 * Chi chiama deve aver già controllato che la propria squadra sia nella lega.
 */
export async function loadRivalRosters(
  leagueId: string,
  myTeamId: string,
  catalogPlayers: Promise<CatalogPlayer[]>,
): Promise<CalendarRivals | null> {
  try {
    const admin = createAdminSupabase();
    const [members, listed] = await Promise.all([
      leagueTeamIds(admin, leagueId),
      catalogPlayers,
    ]);
    const teamIds = members.filter((id) => id !== myTeamId);
    if (teamIds.length === 0) return null;
    const numbers = new Map(teamIds.map((id, index) => [id, index]));
    const reads = await readAllChunks(teamIds, (ids, from, to) => admin
      .from("roster_stints")
      .select("fantasy_team_id, player_id, active_from_gameweek, active_until_gameweek")
      .in("fantasy_team_id", ids)
      .order("id")
      .range(from, to));
    if (reads.error) throw new Error(reads.error.message);
    const byId = new Map(listed.map((player) => [player.id, player]));
    const players = new Map<string, CalendarRivals["players"][number]>();
    const stints = reads.data.flatMap((row) => {
      const player = byId.get(row.player_id as string);
      if (!player) return [];
      players.set(player.id, { id: player.id, name: player.fullName, clubId: player.clubId });
      return [{
        team: numbers.get(row.fantasy_team_id as string) as number,
        playerId: player.id,
        from: Number(row.active_from_gameweek),
        until: row.active_until_gameweek == null ? null : Number(row.active_until_gameweek),
      }];
    });
    return { players: [...players.values()], stints };
  } catch (error) {
    void reportError("Schermata Calendario: rose degli avversari", error);
    return null;
  }
}

/** Se le formazioni non si leggono, i calciatori restano segnati senza distinguere la panchina. */
export async function loadStartersByRound(seasonId: string, teamId: string): Promise<Record<number, string[]>> {
  try {
    const admin = createAdminSupabase();
    const [weeks, lineups] = await Promise.all([
      admin.from("gameweeks").select("id, number").eq("season_id", seasonId),
      admin.from("lineups").select("gameweek_id, lineup_slots(player_id, is_starter)").eq("fantasy_team_id", teamId),
    ]);
    if (weeks.error) throw new Error(weeks.error.message);
    if (lineups.error) throw new Error(lineups.error.message);
    const numbers = new Map((weeks.data ?? []).map((week) => [week.id as string, Number(week.number)]));
    const byRound: Record<number, string[]> = {};
    for (const lineup of lineups.data ?? []) {
      const number = numbers.get(lineup.gameweek_id as string);
      const slots = (lineup.lineup_slots ?? []) as { player_id: string; is_starter: boolean }[];
      const starters = slots.filter((slot) => slot.is_starter).map((slot) => slot.player_id);
      if (number !== undefined && starters.length > 0) byRound[number] = starters;
    }
    return byRound;
  } catch (error) {
    void reportError("Schermata Calendario: formazioni della squadra", error);
    return {};
  }
}

export async function loadSerieACalendar(): Promise<{ title: string; focus: number; rounds: SerieARound[] }> {
  const admin = createAdminSupabase();
  const season = await getCurrentSeason(admin);
  // I nomi dei club non dipendono dalle partite: partono subito.
  const clubsRead = early(Promise.resolve(admin.from("clubs").select("id, code, club_translations(locale, short_name, name)")));
  const weeks = await admin
    .from("gameweeks")
    .select("id, number, status")
    .eq("season_id", season.id)
    .gte("number", 1)
    .lte("number", 38)
    .order("number", { ascending: true });
  if (weeks.error) throw new Error(weeks.error.message);
  const rows = weeks.data ?? [];
  const ids = rows.map((week) => week.id as string);
  const matches = ids.length === 0
    ? { data: [], error: null }
    : await admin
      .from("real_matches")
      .select("id, gameweek_id, kickoff_at, home_club_id, away_club_id, home_goals, away_goals")
      .in("gameweek_id", ids)
      .order("kickoff_at", { ascending: true });
  const plain = matches.error && /home_goals|away_goals/i.test(matches.error.message)
    ? await admin
      .from("real_matches")
      .select("id, gameweek_id, kickoff_at, home_club_id, away_club_id")
      .in("gameweek_id", ids)
      .order("kickoff_at", { ascending: true })
    : matches;
  if (plain.error) throw new Error(plain.error.message);
  const clubs = await clubsRead;
  if (clubs.error) throw new Error(clubs.error.message);
  const names = new Map((clubs.data ?? []).map((club) => {
    const translations = club.club_translations as { locale?: string; short_name?: string; name?: string }[] | null;
    const label = translations?.find((item) => item.locale === "it") ?? translations?.[0];
    const short = label?.short_name || label?.name || (club.code as string) || "Club";
    return [club.id as string, { short, name: label?.name || short }] as const;
  }));
  const byWeek = new Map<string, SerieAMatch[]>();
  for (const match of plain.data ?? []) {
    const record = match as {
      id: string;
      gameweek_id: string;
      kickoff_at: string;
      home_club_id: string;
      away_club_id: string;
      home_goals?: number | null;
      away_goals?: number | null;
    };
    const list = byWeek.get(record.gameweek_id) ?? [];
    list.push({
      id: record.id,
      home: names.get(record.home_club_id)?.short ?? "Casa",
      away: names.get(record.away_club_id)?.short ?? "Trasferta",
      homeName: names.get(record.home_club_id)?.name ?? "Casa",
      awayName: names.get(record.away_club_id)?.name ?? "Trasferta",
      homeClubId: record.home_club_id,
      awayClubId: record.away_club_id,
      kickoffAt: record.kickoff_at,
      homeGoals: record.home_goals == null ? null : Number(record.home_goals),
      awayGoals: record.away_goals == null ? null : Number(record.away_goals),
    });
    byWeek.set(record.gameweek_id, list);
  }
  const rounds = rows.map((week) => ({
    number: Number(week.number),
    status: week.status as string,
    matches: byWeek.get(week.id as string) ?? [],
  }));
  const open = rounds.find((round) => round.status !== "scored" && round.status !== "final");
  return {
    title: season.competitionName,
    focus: open?.number ?? rounds.at(-1)?.number ?? 1,
    rounds,
  };
}
