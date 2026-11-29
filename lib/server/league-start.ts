// Il via a un campionato a scontri diretti, dato dall'admin di lega: nasce il calendario con le
// squadre di quel momento e non entra più nessuno. Finché la prima giornata del calendario non è
// cominciata si può tornare indietro.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { H2hCalendar } from "@/lib/h2h";
import { awaitsStart, hasHeadToHead, moveHybridPhases, parseLeagueRules, weekScoreMode } from "@/lib/league-rules";
import { freezeH2hCalendars } from "@/lib/server/h2h-calendar";
import { leagueTeamIds } from "@/lib/server/league-members";
import { getLeagueDetail } from "@/lib/server/leagues";
import { assertWritesOpen } from "@/lib/server/maintenance";
import { markLeagueStandingsStale } from "@/lib/server/standings-stale";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { LeagueDetail } from "@/lib/types";

export type ChampionshipState = {
  /** La lega ha scontri diretti. */
  duel: boolean;
  /** Aspetta il via: non si contano risultati. */
  pending: boolean;
  /** La prima giornata del calendario, se il campionato è avviato. */
  startedAt: number | null;
  /** La giornata da cui partirebbe il campionato avviandolo adesso. */
  nextMatchday: number | null;
  /** Quante squadre ci sono (dopo il via: quante in calendario). */
  teams: number;
  /** Avviato, ma la prima giornata del calendario non è ancora cominciata. */
  canReopen: boolean;
};

type Week = { number: number; status: string; deadline_at: string };

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

const stillOpen = (week: Week, now: number) => (
  (week.status === "scheduled" || week.status === "open") && Date.parse(week.deadline_at) > now
);

async function leagueWeeks(admin: SupabaseClient, league: LeagueDetail) {
  const weeks = await admin
    .from("gameweeks")
    .select("number, status, deadline_at")
    .eq("season_id", league.seasonId)
    .gte("number", league.startMatchday)
    .lte("number", league.endMatchday)
    .order("number", { ascending: true });
  if (weeks.error) throw new Error(weeks.error.message);
  return (weeks.data ?? []) as Week[];
}

function stateOf(league: LeagueDetail, weeks: Week[], now: number): ChampionshipState {
  const duel = hasHeadToHead(league.rules);
  const start = duel ? league.rules.h2h.started : null;
  const first = start ? weeks.find((week) => week.number === start.matchday) : undefined;
  const pending = awaitsStart(league.rules);
  // Chi aspetta il via parte dalla prima giornata aperta; chi giocava già, dalla prima di scontri.
  const next = weeks.find((week) => stillOpen(week, now)
    && (pending || weekScoreMode(league.rules, week.number) === "head_to_head"))?.number ?? null;
  // Con la coppa servono due giornate: una di regular season e una di coppa.
  const noRoomForCup = pending && league.rules.format === "hybrid" && next !== null && next >= league.endMatchday;
  return {
    duel,
    pending,
    startedAt: start?.matchday ?? null,
    nextMatchday: noRoomForCup ? null : next,
    teams: start ? start.teams.length : league.participants.length,
    canReopen: Boolean(first && stillOpen(first, now)),
  };
}

export async function championshipState(userId: string, leagueId: string, now = Date.now()) {
  const league = await getLeagueDetail(userId, leagueId);
  return stateOf(league, await leagueWeeks(createAdminSupabase(), league), now);
}

async function managedLeague(userId: string, leagueId: string) {
  const [league] = await Promise.all([getLeagueDetail(userId, leagueId), assertWritesOpen()]);
  if (!league.isManager) throw httpError("Solo l'admin della lega può avviare il campionato.", 403);
  if (!hasHeadToHead(league.rules)) throw httpError("Il via serve solo alle leghe con scontri diretti.", 400);
  return league;
}

/** Le impostazioni come sono scritte adesso: se ne cambia solo il calendario. */
async function readRaw(admin: SupabaseClient, leagueId: string) {
  const row = await admin.from("private_leagues").select("settings, competition_format").eq("id", leagueId).single();
  if (row.error) throw new Error(row.error.message);
  const settings = row.data.settings && typeof row.data.settings === "object" ? row.data.settings as Record<string, unknown> : {};
  return { settings, rules: parseLeagueRules(settings, row.data.competition_format) };
}

async function saveCalendar(
  admin: SupabaseClient,
  leagueId: string,
  settings: Record<string, unknown>,
  calendar: H2hCalendar,
  startMatchday?: number,
) {
  const saved = await admin
    .from("private_leagues")
    .update({ settings: { ...settings, h2h: calendar }, ...(startMatchday === undefined ? {} : { start_matchday: startMatchday }) })
    .eq("id", leagueId);
  if (saved.error) throw new Error(saved.error.message);
}

export async function startChampionship(userId: string, leagueId: string, now = Date.now()) {
  const league = await managedLeague(userId, leagueId);
  if (league.rules.h2h.started) throw httpError("Il campionato è già avviato.", 409);
  const admin = createAdminSupabase();
  const state = stateOf(league, await leagueWeeks(admin, league), now);
  const from = state.nextMatchday;
  if (from === null) throw httpError("Per questa lega non ci sono più giornate da giocare.", 409);
  const teams = await leagueTeamIds(admin, leagueId);
  if (teams.length < 2) throw httpError("Servono almeno due squadre per avviare il campionato.", 409);

  // In una lega che giocava già, le giornate iniziate restano com'erano.
  if (!state.pending) await freezeH2hCalendars(admin, [leagueId], [], now);
  const { settings, rules } = await readRaw(admin, leagueId);
  const calendar: H2hCalendar = {
    ...rules.h2h,
    since: state.pending ? from : Math.min(rules.h2h.since, from),
    needsStart: false,
    started: { matchday: from, teams: [...teams].sort(), fresh: state.pending },
    frozen: state.pending ? [] : rules.h2h.frozen,
  };
  // Una lega che aspettava il via comincia da qui: le giornate passate non la riguardano, e nelle
  // leghe «A fasi» la regular season parte dal via con la coppa che resta in fondo.
  const written = state.pending && rules.format === "hybrid"
    ? { ...settings, phases: moveHybridPhases(rules.phases, from, league.endMatchday) }
    : settings;
  await saveCalendar(admin, leagueId, written, calendar, state.pending ? from : undefined);
  // Chi è entrato proprio in questi istanti fa parte del campionato.
  const after = await leagueTeamIds(admin, leagueId);
  if (after.some((teamId) => !teams.includes(teamId))) {
    const everyone = [...new Set([...teams, ...after])].sort();
    await saveCalendar(admin, leagueId, written, { ...calendar, started: { matchday: from, teams: everyone, fresh: state.pending } });
  }
  await markLeagueStandingsStale([leagueId]);
  return { matchday: from, teams: teams.length };
}

export async function reopenChampionship(userId: string, leagueId: string, now = Date.now()) {
  const league = await managedLeague(userId, leagueId);
  const start = league.rules.h2h.started;
  if (!start) throw httpError("Il campionato non è avviato: le iscrizioni sono già aperte.", 409);
  const admin = createAdminSupabase();
  if (!stateOf(league, await leagueWeeks(admin, league), now).canReopen) {
    throw httpError("La prima giornata del campionato è cominciata: le iscrizioni non si riaprono.", 409);
  }
  const { settings, rules } = await readRaw(admin, leagueId);
  await saveCalendar(admin, leagueId, settings, { ...rules.h2h, started: null, needsStart: start.fresh });
  await markLeagueStandingsStale([leagueId]);
}
