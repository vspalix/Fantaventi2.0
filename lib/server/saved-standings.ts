// Classifiche salvate «in ombra» (docs/PROPOSTA_CLASSIFICHE_SALVATE.md, passo 3): si calcolano con lo
// stesso codice delle schermate, si salvano e si confrontano. Nessuna schermata le legge ancora.
import { createHash } from "node:crypto";
import { logSkippedJob, realJobsAllowed } from "@/lib/outbound";
import { listPlayableSeasons } from "@/lib/server/catalog";
import { reportError } from "@/lib/server/error-report";
import { standingsFor, type GameweekRow } from "@/lib/server/league-hub";
import { isHeldMatch } from "@/lib/server/held-lineup";
import { claimNotices } from "@/lib/server/lineup-reminder";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { loadWeekMatchState } from "@/lib/server/roster";
import { checkStandingsQuery, markStale, MissingStandingsTables } from "@/lib/server/standings-stale";
import { alertStandingsMismatch } from "@/lib/server/telegram-alert";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { ScoreParts } from "@/lib/server/league-scores";
import type { StandingRow } from "@/lib/types";

type Admin = ReturnType<typeof createAdminSupabase>;

/** Leghe prese a ogni richiesta al database. */
const CLAIM = 5;
/** Confronti all'ora: bastano a coprire poche leghe ogni ora senza pesare. */
const CHECKS_PER_HOUR = 5;

/**
 * Un'impronta di ciò che muove le classifiche di tutta la stagione: giornate chiuse o calcolate,
 * partite rinviate, voti delle giornate calcolate, ruoli e regole generali.
 */
async function seasonFingerprint(admin: Admin, seasonId: string, now: number) {
  const [weekQuery, matchState, seasonQuery, roles] = await Promise.all([
    admin.from("gameweeks").select("*").eq("season_id", seasonId).order("number"),
    loadWeekMatchState(admin, seasonId, now),
    admin.from("seasons").select("rulesets(definition)").eq("id", seasonId).single(),
    readAllRows((from, to) => admin
      .from("player_registrations")
      .select("id, player_id, club_id, role, effective_from_gameweek, effective_to_gameweek")
      .eq("season_id", seasonId)
      .order("id")
      .range(from, to)),
  ]);
  for (const error of [weekQuery.error, seasonQuery.error, roles.error]) checkStandingsQuery(error);
  const weeks = (weekQuery.data ?? []) as (GameweekRow & { scored_at?: string | null })[];
  const weekIds = weeks.map((week) => week.id);
  const counted = weeks.filter((week) => week.status === "scored" || week.status === "final").map((week) => week.id);

  const matches = await readAllChunks(weekIds, (ids, from, to) => admin
    .from("real_matches")
    .select("*")
    .in("gameweek_id", ids)
    .order("id")
    .range(from, to));
  checkStandingsQuery(matches.error);
  const imports = await readAllChunks(counted, (ids, from, to) => admin
    .from("vote_imports")
    .select("id, payload_hash")
    .in("gameweek_id", ids)
    .order("id")
    .range(from, to));
  checkStandingsQuery(imports.error);

  const parts = {
    // Si alza quando cambia il modo di contare, così tutte le leghe si ricalcolano senza falsi avvisi.
    calcolo: 2,
    // «scored» e «final» valgono uguale: il passaggio dopo il periodo dei ricorsi non cambia i punti.
    weeks: weeks.map((week) => [
      week.id,
      week.status === "final" ? "scored" : week.status,
      new Date(week.deadline_at).getTime() <= now || matchState.inPlay.has(week.number),
      week.scored_at ?? null,
    ]),
    held: matches.data.filter(isHeldMatch).map((row) => [row.gameweek_id, row.home_club_id, row.away_club_id]),
    votes: imports.data.map((row) => [row.id, row.payload_hash]),
    roles: roles.data,
    rules: seasonQuery.data,
  };
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

const seasonKey = (seasonId: string) => `standings-season:${seasonId}:`;

/** Se la stagione è cambiata dall'ultimo giro, tutte le sue leghe vanno ricalcolate. */
async function markChangedSeasons(admin: Admin, now: number) {
  let marked = 0;
  for (const season of await listPlayableSeasons(admin)) {
    const key = `${seasonKey(season.id)}${await seasonFingerprint(admin, season.id, now)}`;
    const known = await admin.from("engagement_notices").select("dedupe_key").eq("dedupe_key", key).maybeSingle();
    checkStandingsQuery(known.error);
    if (known.data) continue;
    const leagues = await readAllRows((from, to) => admin
      .from("private_leagues")
      .select("id")
      .eq("season_id", season.id)
      .order("id")
      .range(from, to));
    checkStandingsQuery(leagues.error);
    await markStale(admin, leagues.data.map((row) => row.id as string));
    marked += leagues.data.length;
    // Si annota solo dopo aver segnato: se il giro si interrompe, il prossimo ripete.
    // Resta una sola impronta per stagione, così anche un ritorno a com'era prima viene visto.
    checkStandingsQuery((await admin.from("engagement_notices").delete().like("dedupe_key", `${seasonKey(season.id)}%`)).error);
    await claimNotices(admin, [key]);
  }
  return marked;
}

export type WeekRow = {
  fantasy_team_id: string;
  points: number;
  captain_points: number;
  defense_points: number;
  fair_play: number;
  fielded: boolean;
  office: boolean;
};

export type LeagueSnapshot = {
  name: string;
  rows: StandingRow[];
  weeks: { gameweekId: string; number: number; rows: WeekRow[] }[];
  /** Giornate della lega senza punti ufficiali: le righe salvate vanno tolte. */
  openWeekIds: string[];
  throughMatchday: number | null;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** La classifica di una lega calcolata adesso, con lo stesso codice delle schermate. */
export async function computeLeagueSnapshot(admin: Admin, leagueId: string, now = Date.now()): Promise<LeagueSnapshot | null> {
  const league = await admin.from("private_leagues").select("*").eq("id", leagueId).maybeSingle();
  if (league.error) throw new Error(league.error.message);
  if (!league.data) return null;
  const seasonId = league.data.season_id as string;
  const startMatchday = Number(league.data.start_matchday ?? 1);
  const endMatchday = Number(league.data.end_matchday ?? 38);
  const [members, weekQuery, matchState] = await Promise.all([
    readAllRows((from, to) => admin
      .from("private_league_members")
      .select("fantasy_team_id, fantasy_teams(name)")
      .eq("private_league_id", leagueId)
      .order("fantasy_team_id")
      .range(from, to)),
    admin
      .from("gameweeks")
      .select("id, number, deadline_at, status")
      .eq("season_id", seasonId)
      .gte("number", startMatchday)
      .lte("number", endMatchday)
      .order("number", { ascending: true }),
    loadWeekMatchState(admin, seasonId, now),
  ]);
  if (members.error) throw new Error(members.error.message);
  if (weekQuery.error) throw new Error(weekQuery.error.message);
  const participants = members.data.map((row) => {
    const team = (Array.isArray(row.fantasy_teams) ? row.fantasy_teams[0] : row.fantasy_teams) as { name?: string } | null;
    return { fantasyTeamId: row.fantasy_team_id as string, userId: "", teamName: team?.name ?? "", displayName: "" };
  });
  const gameweeks = (weekQuery.data ?? []) as GameweekRow[];

  const parts = new Map<string, ScoreParts>();
  const lineups = new Map<string, { office: boolean }>();
  const standings = await standingsFor(
    admin,
    { id: leagueId, seasonId, startMatchday },
    participants,
    gameweeks,
    now,
    matchState.inPlay,
    parts,
    lineups,
  );
  // Senza punti ricalcolati la schermata ripiega sui totali generali: quelli non si salvano.
  if (!standings.weekPoints) throw new Error("Punti della lega non calcolati.");

  const weeks: LeagueSnapshot["weeks"] = [];
  const openWeekIds: string[] = [];
  for (const week of gameweeks) {
    if (week.status !== "scored" && week.status !== "final") {
      openWeekIds.push(week.id);
      continue;
    }
    const rows = participants.flatMap(({ fantasyTeamId }) => {
      const key = `${fantasyTeamId}:${week.id}`;
      const points = standings.weekPoints?.get(key);
      if (points === undefined) return [];
      const extra = parts.get(key);
      return [{
        fantasy_team_id: fantasyTeamId,
        points: round2(points),
        captain_points: round2(extra?.captain ?? 0),
        defense_points: round2(extra?.defense ?? 0),
        fair_play: round2(extra?.fairPlay ?? 0),
        fielded: lineups.has(key),
        office: lineups.get(key)?.office ?? false,
      }];
    });
    weeks.push({ gameweekId: week.id, number: week.number, rows });
  }
  return {
    name: String(league.data.name ?? "Lega"),
    rows: standings.rows,
    weeks,
    openWeekIds,
    throughMatchday: weeks.at(-1)?.number ?? null,
  };
}

/** Calcola e salva una lega. `version` è la richiesta presa in carico. */
async function saveLeague(admin: Admin, leagueId: string, version: number, now: number) {
  const snapshot = await computeLeagueSnapshot(admin, leagueId, now);
  if (!snapshot) return;
  for (const week of snapshot.weeks) {
    checkStandingsQuery((await admin.rpc("save_league_week_scores", { p_league_id: leagueId, p_gameweek_id: week.gameweekId, p_rows: week.rows })).error);
  }
  if (snapshot.openWeekIds.length > 0) {
    checkStandingsQuery((await admin.from("league_week_scores").delete().eq("private_league_id", leagueId).in("gameweek_id", snapshot.openWeekIds)).error);
  }
  checkStandingsQuery((await admin.rpc("save_league_standings", {
    p_league_id: leagueId,
    p_version: version,
    p_through_matchday: snapshot.throughMatchday,
    p_rows: snapshot.rows.map((row) => ({
      fantasy_team_id: row.fantasyTeamId,
      rank: row.rank,
      points: row.points,
      real_points: row.realPoints,
      entry_points: row.entryPoints,
      played: row.played,
      skipped: row.skipped,
      average: row.average,
      best: row.best,
    })),
  })).error);
}

type StateRow = { private_league_id: string; requested_version: number | string; computed_version: number | string };

const same = (saved: unknown, live: number | null) => (
  live === null ? saved === null || saved === undefined : saved !== null && saved !== undefined && Math.abs(Number(saved) - live) < 0.006
);

/** Le differenze tra ciò che è salvato e il calcolo di adesso, a parole brevi. */
async function differences(admin: Admin, leagueId: string, snapshot: LeagueSnapshot) {
  const standings = await readAllRows((from, to) => admin
    .from("league_standings")
    .select("fantasy_team_id, rank, points, real_points, entry_points, played, skipped, average, best")
    .eq("private_league_id", leagueId)
    .order("fantasy_team_id")
    .range(from, to));
  checkStandingsQuery(standings.error);
  const scores = await readAllRows((from, to) => admin
    .from("league_week_scores")
    .select("gameweek_id, fantasy_team_id, points, captain_points, defense_points, fair_play, fielded, office")
    .eq("private_league_id", leagueId)
    .order("gameweek_id")
    .order("fantasy_team_id")
    .range(from, to));
  checkStandingsQuery(scores.error);

  const found: string[] = [];
  const saved = new Map(standings.data.map((row) => [row.fantasy_team_id as string, row]));
  for (const row of snapshot.rows) {
    const old = saved.get(row.fantasyTeamId);
    saved.delete(row.fantasyTeamId);
    if (!old) {
      found.push(`${row.teamName}: manca in classifica`);
      continue;
    }
    const equal = same(old.rank, row.rank) && same(old.points, row.points) && same(old.real_points, row.realPoints)
      && same(old.entry_points, row.entryPoints) && same(old.played, row.played) && same(old.skipped, row.skipped)
      && same(old.average, row.average) && same(old.best, row.best);
    if (!equal) found.push(`${row.teamName}: salvati ${Number(old.points)} punti (${old.rank}º), ora ${row.points} (${row.rank}º)`);
  }
  if (saved.size > 0) found.push(`${saved.size} squadre salvate che non sono più nella lega`);

  const savedScores = new Map(scores.data.map((row) => [`${row.fantasy_team_id}:${row.gameweek_id}`, row]));
  for (const week of snapshot.weeks) {
    let wrong = 0;
    for (const row of week.rows) {
      const key = `${row.fantasy_team_id}:${week.gameweekId}`;
      const old = savedScores.get(key);
      savedScores.delete(key);
      const equal = Boolean(old) && same(old?.points, row.points) && same(old?.captain_points, row.captain_points)
        && same(old?.defense_points, row.defense_points) && same(old?.fair_play, row.fair_play)
        && old?.fielded === row.fielded && old?.office === row.office;
      if (!equal) wrong += 1;
    }
    if (wrong > 0) found.push(`giornata ${week.number}: ${wrong} punteggi diversi`);
  }
  if (savedScores.size > 0) found.push(`${savedScores.size} punteggi salvati in più`);
  return found;
}

async function readState(admin: Admin, leagueId: string) {
  const state = await admin
    .from("league_standings_state")
    .select("private_league_id, requested_version, computed_version")
    .eq("private_league_id", leagueId)
    .maybeSingle();
  checkStandingsQuery(state.error);
  return state.data as StateRow | null;
}

const upToDate = (state: StateRow) => Number(state.computed_version) >= Number(state.requested_version);

/**
 * Confronta una lega aggiornata con il calcolo di adesso. Una differenza vuol dire che un cambiamento
 * non ha segnato la lega: si avvisa, si annota e si ricalcola.
 */
export async function compareSavedStandings(leagueId: string, now = Date.now()) {
  const admin = createAdminSupabase();
  const before = await readState(admin, leagueId);
  if (!before || !upToDate(before)) return null;
  const snapshot = await computeLeagueSnapshot(admin, leagueId, now);
  if (!snapshot) return null;
  const found = await differences(admin, leagueId, snapshot);
  if (found.length === 0) return found;
  // Se intanto qualcuno l'ha segnata o risalvata, il confronto non vale.
  const after = await readState(admin, leagueId);
  if (!after || String(after.requested_version) !== String(before.requested_version)
    || String(after.computed_version) !== String(before.computed_version)) return null;
  // Al massimo un avviso al giorno per lega; la riga resta come traccia nel database.
  const key = `standings-diff:${leagueId}:${new Date(now).toISOString().slice(0, 10)}`;
  if ((await claimNotices(admin, [key])).has(key)) await alertStandingsMismatch(snapshot.name, found);
  await markStale(admin, [leagueId]);
  return found;
}

/** Qualche lega per ogni ora, presa a caso tra quelle aggiornate. */
async function checkSome(admin: Admin, now: number, until: number) {
  const hour = new Date(now).toISOString().slice(0, 13);
  const prefix = "standings-check:";
  if (!(await claimNotices(admin, [`${prefix}${hour}`])).size) return { checked: 0, different: 0 };
  checkStandingsQuery((await admin.from("engagement_notices").delete().like("dedupe_key", `${prefix}%`).neq("dedupe_key", `${prefix}${hour}`)).error);

  const total = await admin.from("league_standings_state").select("private_league_id", { count: "exact", head: true });
  checkStandingsQuery(total.error);
  const size = total.count ?? 0;
  if (size === 0) return { checked: 0, different: 0 };
  const from = Math.floor(Math.random() * Math.max(1, size - CHECKS_PER_HOUR + 1));
  const sample = await admin
    .from("league_standings_state")
    .select("private_league_id, requested_version, computed_version")
    .order("private_league_id")
    .range(from, from + CHECKS_PER_HOUR - 1);
  checkStandingsQuery(sample.error);
  let checked = 0;
  let different = 0;
  for (const state of (sample.data ?? []) as StateRow[]) {
    if (Date.now() >= until) break;
    try {
      const found = await compareSavedStandings(state.private_league_id, now);
      if (!found) continue;
      checked += 1;
      if (found.length > 0) different += 1;
    } catch (error) {
      if (error instanceof MissingStandingsTables) throw error;
      void reportError("Classifiche salvate: confronto", error);
    }
  }
  return { checked, different };
}

export type StandingsReport = {
  skipped: string | null;
  marked: number;
  saved: number;
  failed: number;
  checked: number;
  different: number;
};

/**
 * Un giro: segna le leghe delle stagioni cambiate, ricalcola quelle da rifare finché c'è tempo e,
 * se la coda è vuota, ne confronta qualcuna. Il giro dopo riprende da dove era.
 */
export async function refreshSavedStandings(options: { until: number; now?: number }): Promise<StandingsReport> {
  const now = options.now ?? Date.now();
  const report: StandingsReport = { skipped: null, marked: 0, saved: 0, failed: 0, checked: 0, different: 0 };
  const admin = createAdminSupabase();
  try {
    if (Date.now() >= options.until) return { ...report, skipped: "Nessun tempo rimasto in questo giro." };
    // Prima di tutto: se le tabelle mancano non si legge altro.
    checkStandingsQuery((await admin.from("league_standings_state").select("private_league_id").limit(1)).error);
    report.marked = await markChangedSeasons(admin, now);

    let drained = false;
    while (Date.now() < options.until && !drained) {
      const claimed = await admin.rpc("claim_stale_league_standings", { p_limit: CLAIM });
      checkStandingsQuery(claimed.error);
      const batch = (claimed.data ?? []) as { league_id: string; version: number | string }[];
      drained = batch.length === 0;
      for (const item of batch) {
        // Le leghe prese e non fatte tornano libere da sole dopo pochi minuti.
        if (Date.now() >= options.until) break;
        try {
          await saveLeague(admin, item.league_id, Number(item.version), now);
          report.saved += 1;
        } catch (error) {
          if (error instanceof MissingStandingsTables) throw error;
          report.failed += 1;
          void reportError("Classifiche salvate: calcolo di una lega", error);
        }
      }
    }
    if (drained && report.saved === 0) {
      const result = await checkSome(admin, now, options.until);
      report.checked = result.checked;
      report.different = result.different;
    }
    return report;
  } catch (error) {
    if (error instanceof MissingStandingsTables) return { ...report, skipped: "Tabelle delle classifiche salvate non presenti." };
    throw error;
  }
}

/** Per la sveglia: non ferma mai la risposta, non nasconde gli errori e dal PC non scrive. */
export async function refreshSavedStandingsSafely(until: number) {
  if (!realJobsAllowed()) {
    logSkippedJob("Classifiche salvate");
    return null;
  }
  try {
    return await refreshSavedStandings({ until });
  } catch (error) {
    void reportError("Classifiche salvate", error);
    return null;
  }
}
