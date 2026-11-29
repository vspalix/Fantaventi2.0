// Il tabellone della coppa si fissa quando la coppa comincia: da lì le qualificate non cambiano più,
// anche se poi cambiano le squadre, le regole o i punteggi della regular season.
// Scrive solo `settings.cup` della lega.
import type { SupabaseClient } from "@supabase/supabase-js";
import { cupCapacity, cupSize, drawTeams, seedTeams, type CupCandidate } from "@/lib/cup";
import { awaitsStart, cupWindow, directCupPhases, isDirectCup, parseLeagueRules, type LeagueRules } from "@/lib/league-rules";
import { logSkippedJob, realJobsAllowed } from "@/lib/outbound";
import { reportError } from "@/lib/server/error-report";
import { lastStartedMatchday } from "@/lib/server/h2h-calendar";
import { leagueTeamIds } from "@/lib/server/league-members";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type CupWeek = { id: string; number: number; status: string; deadline_at: string };
export type CupLeague = { id: string; seasonId: string; startMatchday: number; endMatchday: number };
export type CupParticipant = { fantasyTeamId: string; userId: string; teamName: string; displayName: string };

export const isCountedWeek = (week: { status: string }) => week.status === "scored" || week.status === "final";

export async function cupWeeks(admin: SupabaseClient, league: CupLeague) {
  const query = await admin
    .from("gameweeks")
    .select("id, number, status, deadline_at")
    .eq("season_id", league.seasonId)
    .gte("number", league.startMatchday)
    .lte("number", league.endMatchday)
    .order("number", { ascending: true });
  if (query.error) throw new Error(query.error.message);
  return (query.data ?? []).map((row) => ({ ...row, number: Number(row.number) })) as CupWeek[];
}

export async function seasonLastMatchday(admin: SupabaseClient, seasonId: string) {
  const { count, error } = await admin.from("gameweeks").select("id", { count: "exact", head: true }).eq("season_id", seasonId);
  if (error) throw new Error(error.message);
  return count && count > 0 ? count : 38;
}

/** A che punto è la coppa: cominciata, e con la regular season tutta calcolata. */
export function cupClock(window: { from: number }, weeks: readonly CupWeek[], league: CupLeague, now: number) {
  const regular = weeks.filter((week) => week.number < window.from);
  return {
    started: lastStartedMatchday(weeks, league.startMatchday, now) >= window.from,
    // Nell'eliminazione diretta non c'è niente da aspettare.
    regularDone: regular.every(isCountedWeek),
  };
}

/**
 * Le squadre in coppa adesso, in ordine di tabellone: secondo la classifica, calcolata come nella
 * schermata della lega, oppure a sorteggio nell'eliminazione diretta.
 */
export async function currentCupSeeds(
  admin: ReturnType<typeof createAdminSupabase>,
  league: CupLeague,
  rules: LeagueRules,
  participants: CupParticipant[],
  weeks: readonly CupWeek[],
  now: number,
) {
  const window = cupWindow(rules, { from: league.startMatchday, to: league.endMatchday });
  if (!window) return [];
  if (isDirectCup(rules)) {
    const draw = drawTeams(league.id, participants.map((team) => team.fantasyTeamId));
    return draw.slice(0, cupSize(0, draw.length, window.to - window.from + 1));
  }
  // Importata qui: la schermata della lega e questo file si usano a vicenda.
  const { standingsFor } = await import("@/lib/server/league-hub");
  const standings = await standingsFor(admin, league, participants, [...weeks], now, new Set());
  if (!standings.weekPoints) throw new Error("Coppa: punti della regular season non calcolati.");
  const regular = weeks.filter((week) => week.number < window.from && isCountedWeek(week));
  const candidates: CupCandidate[] = standings.rows.map((row) => ({
    teamId: row.fantasyTeamId,
    teamName: row.teamName,
    points: row.points,
    realPoints: row.realPoints,
    played: row.played,
    tieBreak: row.fantasy ?? 0,
    fantasyPoints: regular.reduce((sum, week) => sum + (standings.weekPoints?.get(`${row.fantasyTeamId}:${week.id}`) ?? 0), 0),
  }));
  return seedTeams(candidates, rules.cup.qualifiers, window.to - window.from + 1);
}

async function membersOf(admin: SupabaseClient, leagueId: string): Promise<CupParticipant[]> {
  const members = await readAllRows((from, to) => admin
    .from("private_league_members")
    .select("fantasy_team_id")
    .eq("private_league_id", leagueId)
    .order("fantasy_team_id")
    .range(from, to));
  if (members.error) throw new Error(members.error.message);
  const ids = members.data.map((row) => row.fantasy_team_id as string);
  const teams = await readAllChunks(ids, (part, from, to) => admin
    .from("fantasy_teams")
    .select("id, name")
    .in("id", part)
    .order("id")
    .range(from, to));
  if (teams.error) throw new Error(teams.error.message);
  const names = new Map(teams.data.map((row) => [row.id as string, String(row.name)]));
  return ids.map((id) => ({ fantasyTeamId: id, userId: "", teamName: names.get(id) ?? "", displayName: "" }));
}

export type CupChange = {
  /** Squadre che stanno per uscire dalla lega. */
  leaving?: readonly string[];
  /** Squadre che stanno per essere cancellate del tutto, formazioni comprese. */
  erased?: readonly string[];
  now?: number;
};

async function freezeOne(admin: ReturnType<typeof createAdminSupabase>, leagueId: string, change: CupChange) {
  const now = change.now ?? Date.now();
  const found = await admin
    .from("private_leagues")
    .select("season_id, settings, competition_format, start_matchday, end_matchday")
    .eq("id", leagueId)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  if (!found.data) return false;
  let rules = parseLeagueRules(found.data.settings, found.data.competition_format);
  const league: CupLeague = {
    id: leagueId,
    seasonId: found.data.season_id as string,
    startMatchday: Number(found.data.start_matchday ?? 1) || 1,
    endMatchday: Number(found.data.end_matchday ?? 38) || 38,
  };
  // Eliminazione diretta non ancora fissata: la durata segue le squadre di adesso.
  const refit = isDirectCup(rules) && rules.cup.seeds.length === 0;
  if (refit) {
    const last = await seasonLastMatchday(admin, league.seasonId);
    const teams = await leagueTeamIds(admin, leagueId);
    rules = { ...rules, phases: directCupPhases(rules.cup, league.startMatchday, teams.length, last) };
    league.endMatchday = rules.phases[0].toMatchday;
  }
  const window = cupWindow(rules, { from: league.startMatchday, to: league.endMatchday });
  if (!window) return false;
  const weeks = await cupWeeks(admin, league);
  const clock = cupClock(window, weeks, league, now);
  if (!clock.started) return false;

  let cup = rules.cup;
  let changed = false;
  if (cup.seeds.length === 0) {
    if (!clock.regularDone) return false;
    const seeds = await currentCupSeeds(admin, league, rules, await membersOf(admin, leagueId), weeks, now);
    if (seeds.length < 2) return false;
    cup = { ...cup, seeds, out: {}, gone: {} };
    changed = true;
  }

  const erased = new Set(change.erased ?? []);
  const gone = [...new Set([...(change.leaving ?? []), ...erased])].filter((teamId) => cup.seeds.includes(teamId));
  if (gone.length > 0) {
    const next = lastStartedMatchday(weeks, league.startMatchday, now) + 1;
    cup = { ...cup, out: { ...cup.out, ...Object.fromEntries(gone.map((teamId) => [teamId, next])) } };
    changed = true;
    // Di chi viene cancellato restano solo i fantapunti delle giornate di coppa già calcolate.
    const lost = gone.filter((teamId) => erased.has(teamId));
    const settled = weeks.filter((week) => week.number >= window.from && week.number <= window.to && isCountedWeek(week));
    if (lost.length > 0 && settled.length > 0) {
      const points = await fantasyPointsForLeague(leagueId, league.seasonId, lost, settled);
      const kept = { ...cup.gone };
      for (const teamId of lost) {
        const rows = { ...kept[teamId] };
        for (const week of settled) {
          const value = points.get(`${teamId}:${week.id}`);
          if (value !== undefined) rows[String(week.number)] = value;
        }
        kept[teamId] = rows;
      }
      cup = { ...cup, gone: kept };
    }
  }
  if (!changed) return false;
  // Le impostazioni si rileggono adesso: nel frattempo possono essere cambiate.
  const fresh = await admin.from("private_leagues").select("settings").eq("id", leagueId).maybeSingle();
  if (fresh.error) throw new Error(fresh.error.message);
  const settings = fresh.data?.settings && typeof fresh.data.settings === "object" ? fresh.data.settings as Record<string, unknown> : {};
  const saved = await admin.from("private_leagues").update(refit
    ? { end_matchday: league.endMatchday, settings: { ...settings, cup, phases: rules.phases } }
    : { settings: { ...settings, cup } }).eq("id", leagueId);
  if (saved.error) throw new Error(saved.error.message);
  return true;
}

/**
 * Eliminazione diretta non ancora cominciata: dopo un ingresso o un'uscita la lega finisce con la
 * finale delle squadre di adesso. Non ferma mai l'operazione.
 */
export async function fitDirectCups(admin: ReturnType<typeof createAdminSupabase>, leagueIds: readonly string[]) {
  for (const leagueId of new Set(leagueIds)) {
    try {
      const found = await admin
        .from("private_leagues")
        .select("season_id, settings, competition_format, start_matchday, end_matchday")
        .eq("id", leagueId)
        .maybeSingle();
      if (found.error) throw new Error(found.error.message);
      if (!found.data) continue;
      const rules = parseLeagueRules(found.data.settings, found.data.competition_format);
      if (!isDirectCup(rules) || rules.cup.seeds.length > 0) continue;
      const start = Number(found.data.start_matchday ?? 1) || 1;
      const last = await seasonLastMatchday(admin, found.data.season_id as string);
      const phases = directCupPhases(rules.cup, start, (await leagueTeamIds(admin, leagueId)).length, last);
      const end = phases[0].toMatchday;
      if (end === Number(found.data.end_matchday) && end === rules.phases[0].toMatchday) continue;
      const settings = found.data.settings && typeof found.data.settings === "object" ? found.data.settings as Record<string, unknown> : {};
      const saved = await admin.from("private_leagues").update({ end_matchday: end, settings: { ...settings, phases } }).eq("id", leagueId);
      if (saved.error) throw new Error(saved.error.message);
    } catch (error) {
      void reportError("Coppa: durata dell'eliminazione diretta", error);
    }
  }
}

/**
 * In una lega con la coppa si entra solo prima che cominci; nell'eliminazione diretta anche solo
 * finché le giornate bastano a far giocare tutte. Lancia il messaggio per chi sta entrando.
 */
export async function assertCupAcceptsTeam(admin: ReturnType<typeof createAdminSupabase>, leagueId: string, now = Date.now()) {
  const found = await admin
    .from("private_leagues")
    .select("season_id, settings, competition_format, start_matchday, end_matchday")
    .eq("id", leagueId)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  if (!found.data) return;
  const rules = parseLeagueRules(found.data.settings, found.data.competition_format);
  // Prima del via del campionato la coppa non è cominciata.
  if (rules.format !== "hybrid" || awaitsStart(rules)) return;
  const league: CupLeague = {
    id: leagueId,
    seasonId: found.data.season_id as string,
    startMatchday: Number(found.data.start_matchday ?? 1) || 1,
    endMatchday: Number(found.data.end_matchday ?? 38) || 38,
  };
  const window = cupWindow(rules, { from: league.startMatchday, to: Math.max(league.endMatchday, league.startMatchday) });
  if (!window) return;
  const refused = (message: string) => Object.assign(new Error(message), { status: 409 });
  const weeks = await cupWeeks(admin, league);
  if (rules.cup.seeds.length > 0 || cupClock(window, weeks, league, now).started) {
    throw refused("La coppa di questa lega è già iniziata: non si può più entrare.");
  }
  if (!isDirectCup(rules)) return;
  const room = cupCapacity(await seasonLastMatchday(admin, league.seasonId) - league.startMatchday + 1);
  if ((await leagueTeamIds(admin, leagueId)).length >= room) {
    throw refused(`La lega è piena: dalla giornata ${league.startMatchday} il campionato ha posto per ${room} squadre al massimo.`);
  }
}

/**
 * Da chiamare PRIMA di far entrare o uscire qualcuno, cambiare le regole o correggere un punteggio.
 * Non ferma mai l'operazione: se non riesce avvisa, e il tabellone si fissa al giro successivo.
 */
export async function keepCupBrackets(
  admin: ReturnType<typeof createAdminSupabase>,
  leagueIds: readonly string[],
  change: CupChange = {},
) {
  for (const leagueId of new Set(leagueIds)) {
    try {
      await freezeOne(admin, leagueId, change);
    } catch (error) {
      void reportError("Coppa: tabellone", error);
    }
  }
}

/** Fissa i tabelloni delle coppe cominciate. La chiama la sveglia dei voti. */
export async function freezeStartedCups(now = Date.now(), until = Number.POSITIVE_INFINITY) {
  const admin = createAdminSupabase();
  const leagues = await readAllRows((from, to) => admin
    .from("private_leagues")
    .select("id, settings")
    .eq("competition_format", "hybrid")
    .order("id")
    .range(from, to));
  if (leagues.error) throw new Error(leagues.error.message);
  let fixed = 0;
  for (const row of leagues.data) {
    if (Date.now() >= until) break;
    if (parseLeagueRules(row.settings, "hybrid").cup.seeds.length > 0) continue;
    try {
      if (await freezeOne(admin, row.id as string, { now })) fixed += 1;
    } catch (error) {
      void reportError("Coppa: tabellone", error);
    }
  }
  return fixed;
}

/** Per la sveglia: non ferma la risposta, non nasconde gli errori e dal PC non scrive. */
export async function freezeStartedCupsSafely(now: number, until: number) {
  if (!realJobsAllowed()) {
    logSkippedJob("Tabelloni delle coppe");
    return null;
  }
  try {
    return await freezeStartedCups(now, until);
  } catch (error) {
    void reportError("Coppa: tabelloni", error);
    return null;
  }
}
