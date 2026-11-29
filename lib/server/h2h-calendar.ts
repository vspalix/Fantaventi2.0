// Prima che in una lega a scontri diretti entri o esca qualcuno, le giornate già iniziate
// si congelano con le squadre di adesso: i risultati giocati non cambiano più.
// Va chiamata PRIMA della modifica. Scrive solo `settings.h2h` della lega.
import type { SupabaseClient } from "@supabase/supabase-js";
import { calendarTeams, freezeCalendar, type H2hCalendar } from "@/lib/h2h";
import { hasHeadToHead, parseLeagueRules, weekScoreMode } from "@/lib/league-rules";
import { leagueTeamIds } from "@/lib/server/league-members";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";

type Week = { id: string; number: number; status: string; deadline_at: string };

const STARTED = new Set(["locked", "scored", "final"]);

/** L'ultima giornata della lega già iniziata; `first - 1` se non è ancora partita. */
export function lastStartedMatchday(weeks: readonly Week[], first: number, now: number) {
  return weeks.reduce((last, week) => (
    STARTED.has(week.status) || Date.parse(week.deadline_at) <= now ? Math.max(last, week.number) : last
  ), first - 1);
}

async function freezeOne(admin: SupabaseClient, leagueId: string, erased: ReadonlySet<string>, now: number) {
  const league = await admin
    .from("private_leagues")
    .select("season_id, settings, competition_format, start_matchday, end_matchday")
    .eq("id", leagueId)
    .maybeSingle();
  if (league.error) throw new Error(league.error.message);
  if (!league.data) return;
  const rules = parseLeagueRules(league.data.settings, league.data.competition_format);
  // Prima del via non ci sono sfide da conservare.
  if (!hasHeadToHead(rules) || rules.h2h.needsStart) return;
  const first = Number(league.data.start_matchday ?? 1) || 1;
  const end = Number(league.data.end_matchday ?? 38) || 38;
  const weekQuery = await admin
    .from("gameweeks")
    .select("id, number, status, deadline_at")
    .eq("season_id", league.data.season_id as string)
    .gte("number", first)
    .lte("number", end)
    .order("number", { ascending: true });
  if (weekQuery.error) throw new Error(weekQuery.error.message);
  const weeks = (weekQuery.data ?? []) as Week[];
  const teams = await leagueTeamIds(admin, leagueId);
  const frozen = freezeCalendar(rules.h2h, teams, first, lastStartedMatchday(weeks, first, now));
  let calendar: H2hCalendar = frozen ?? rules.h2h;
  let changed = frozen !== null;

  // Di chi viene cancellato restano solo i fantapunti delle giornate calcolate, senza nome.
  const leaving = calendarTeams(calendar, []).filter((teamId) => erased.has(teamId));
  if (leaving.length > 0) {
    const settled = weeks.filter((week) => (
      (week.status === "scored" || week.status === "final") && weekScoreMode(rules, week.number) === "head_to_head"
    ));
    const points = await fantasyPointsForLeague(leagueId, league.data.season_id as string, leaving, settled);
    const gone = { ...calendar.gone };
    for (const teamId of leaving) {
      const kept = { ...gone[teamId] };
      for (const week of settled) {
        const value = points.get(`${teamId}:${week.id}`);
        if (value !== undefined) kept[String(week.number)] = value;
      }
      gone[teamId] = kept;
    }
    calendar = { ...calendar, gone };
    changed = true;
  }
  if (!changed) return;
  const settings = league.data.settings && typeof league.data.settings === "object" ? league.data.settings as Record<string, unknown> : {};
  const saved = await admin.from("private_leagues").update({ settings: { ...settings, h2h: calendar } }).eq("id", leagueId);
  if (saved.error) throw new Error(saved.error.message);
}

/** `erased`: le squadre che stanno per essere cancellate del tutto, formazioni comprese. */
export async function freezeH2hCalendars(
  admin: SupabaseClient,
  leagueIds: readonly string[],
  erased: readonly string[] = [],
  now = Date.now(),
) {
  for (const leagueId of new Set(leagueIds)) await freezeOne(admin, leagueId, new Set(erased), now);
}
