// Classifiche salvate «in ombra»: il salvato deve coincidere con il calcolo delle schermate, ricalcolarsi
// quando qualcosa cambia, accorgersi delle differenze e non dare fastidio se le tabelle mancano.
// Finto Supabase in memoria con le quattro funzioni imitate: nessun database vero, nessuna rete.
// Le funzioni vere (SQL) sono provate a parte su PostgreSQL.
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";

const SEASON = "season-1";
const WEEKS = [1, 2, 3];
/** Una lega piccola con le sue particolarità e una oltre le mille squadre. */
const SMALL = "league-a";
const BIG = "league-b";
const LATE = "league-c";
const BIG_TEAMS = 1050;

const SETTINGS = { format: "classic", enrollment: "open", defenseEnabled: false, captainEnabled: false, cleanSheetEnabled: false };

const weekId = (number: number) => `gw-${number}`;
const teamId = (league: string, index: number) => `${league}-team-${String(index).padStart(5, "0")}`;
const playerId = (index: number) => `player-${index % 7}`;
/** I voti dei sette calciatori nella giornata. */
const voteOf = (player: number, week: number) => 5 + ((player + week) % 5) * 0.5;

function seed(): Tables {
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 1, bonus_malus: {}, captain_modifier: [{ min_inclusive: 0, points: 0 }], double_captain_malus: false } }],
    competitions: [{ id: "competition-1", code: "serie-a" }],
    competition_translations: [],
    seasons: [{ id: SEASON, code: "stagione-1", status: "open", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    gameweeks: [], private_leagues: [], private_league_members: [], fantasy_teams: [], profiles: [], player_registrations: [],
    roster_stints: [], lineups: [], lineup_slots: [], player_gameweek_stats: [], vote_imports: [], real_matches: [],
    team_gameweek_scores: [], engagement_notices: [], league_delegates: [],
  };
  for (const number of WEEKS) {
    tables.gameweeks.push({ id: weekId(number), season_id: SEASON, number, status: "scored", scored_at: "2026-09-01T00:00:00Z", deadline_at: new Date(Date.UTC(2025, 7, number)).toISOString() });
    tables.vote_imports.push({ id: `import-${number}`, gameweek_id: weekId(number), payload_hash: `hash-${number}`, source: "prova" });
    for (let player = 0; player < 7; player += 1) {
      tables.player_gameweek_stats.push({
        id: `stat-${number}-${player}`, gameweek_id: weekId(number), player_id: playerId(player), voto: voteOf(player, number),
        goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0,
      });
    }
  }
  for (let player = 0; player < 7; player += 1) {
    tables.player_registrations.push({ id: `reg-${player}`, player_id: playerId(player), season_id: SEASON, role: "DEF", club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
  }
  const league = (id: string, teams: number, extra: Row = {}) => {
    tables.private_leagues.push({
      id, name: `Nome ${id}`, join_code: id, season_id: SEASON, owner_user_id: `${id}-user-0`, settings: SETTINGS,
      competition_format: "classic", start_matchday: 1, end_matchday: 3, is_sandbox: false, ...extra,
    });
    for (let index = 0; index < teams; index += 1) {
      const team = teamId(id, index);
      tables.fantasy_teams.push({ id: team, user_id: `${id}-user-${index}`, season_id: SEASON, name: `Squadra ${String(index).padStart(5, "0")}` });
      tables.private_league_members.push({ private_league_id: id, fantasy_team_id: team });
      // Nella lega piccola la squadra 2 entra alla giornata 3 e la squadra 3 non ha mai schierato.
      const entry = id === SMALL && index === 2 ? 3 : id === SMALL && index === 3 ? null : 1;
      tables.roster_stints.push({ id: `stint-${team}`, fantasy_team_id: team, player_id: playerId(index), active_from_gameweek: entry ?? 2, active_until_gameweek: null });
      for (const number of WEEKS) {
        if (entry === null || number < entry) continue;
        const lineup = `${team}-${number}`;
        // La squadra 1 della lega piccola ha una formazione d'ufficio alla giornata 2.
        tables.lineups.push({ id: lineup, fantasy_team_id: team, gameweek_id: weekId(number), origin: id === SMALL && index === 1 && number === 2 ? "office" : "user" });
        tables.lineup_slots.push({ lineup_id: lineup, player_id: playerId(index), is_captain: false, is_vice_captain: false, is_starter: true, slot_order: 1 });
      }
    }
  };
  league(SMALL, 4);
  league(BIG, BIG_TEAMS);
  return tables;
}

type State = { private_league_id: string; requested_version: number; computed_version: number; through_matchday: number | null; claimed_until: number | null };

/** Le quattro funzioni di `20261129090000_classifiche_salvate.sql`, imitate. */
function installFunctions(fake: FakeSupabase) {
  const states = () => fake.tables.league_standings_state as unknown as State[];
  const stateOf = (id: string) => {
    let state = states().find((row) => row.private_league_id === id);
    if (!state) {
      state = { private_league_id: id, requested_version: 1, computed_version: 0, through_matchday: null, claimed_until: null };
      states().push(state);
    }
    return state;
  };
  Object.assign(fake.tables, { league_week_scores: [], league_standings: [], league_standings_state: [] });
  fake.rpc.mark_league_standings_stale = (args) => {
    for (const id of [...new Set(args.p_league_ids as string[])]) {
      if (!fake.tables.private_leagues.some((row) => row.id === id)) continue;
      if (states().some((row) => row.private_league_id === id)) stateOf(id).requested_version += 1;
      else stateOf(id);
    }
  };
  fake.rpc.claim_stale_league_standings = (args) => states()
    .filter((row) => row.computed_version < row.requested_version && (row.claimed_until === null || row.claimed_until < Date.now()))
    .sort((left, right) => left.private_league_id.localeCompare(right.private_league_id))
    .slice(0, Number(args.p_limit))
    .map((row) => {
      row.claimed_until = Date.now() + 300_000;
      return { league_id: row.private_league_id, version: row.requested_version };
    });
  fake.rpc.save_league_week_scores = (args, tables) => {
    tables.league_week_scores = tables.league_week_scores
      .filter((row) => !(row.private_league_id === args.p_league_id && row.gameweek_id === args.p_gameweek_id));
    for (const row of args.p_rows as Row[]) tables.league_week_scores.push({ private_league_id: args.p_league_id, gameweek_id: args.p_gameweek_id, ...row });
    return (args.p_rows as Row[]).length;
  };
  fake.rpc.save_league_standings = (args, tables) => {
    const state = stateOf(String(args.p_league_id));
    const version = Number(args.p_version);
    if (version < state.computed_version) return false;
    tables.league_standings = tables.league_standings.filter((row) => row.private_league_id !== args.p_league_id);
    for (const row of args.p_rows as Row[]) tables.league_standings.push({ private_league_id: args.p_league_id, ...row });
    Object.assign(state, { computed_version: version, through_matchday: args.p_through_matchday, claimed_until: null });
    return version >= state.requested_version;
  };
}

export async function runSavedStandingsChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  const fake = new FakeSupabase(seed());
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "ALLOW_REAL_NOTIFICATIONS", "ALLOW_REAL_EXTERNAL_CALLS"]) delete process.env[name];
  const said: string[] = [];
  const log = console.info;
  console.info = (...parts: unknown[]) => { said.push(parts.join(" ")); };

  try {
    const saved = await import("../lib/server/saved-standings");
    const stale = await import("../lib/server/standings-stale");
    const { standingsFor } = await import("../lib/server/league-hub");
    const { removeParticipant } = await import("../lib/server/leagues");
    const { createAdminSupabase } = await import("../lib/supabase/admin");

    const run = (ms = 60_000) => saved.refreshSavedStandings({ until: Date.now() + ms });
    const rowsOf = (table: string, league: string) => (fake.tables[table] ?? []).filter((row) => row.private_league_id === league);
    const standingOf = (league: string, index: number) => rowsOf("league_standings", league).find((row) => row.fantasy_team_id === teamId(league, index));
    const stateOf = (league: string) => rowsOf("league_standings_state", league)[0] as unknown as State | undefined;
    const savesSince = (from: number) => fake.calls.slice(from).filter((call) => call.table.startsWith("rpc/save_")).length;
    const dropChecks = () => {
      fake.tables.engagement_notices = fake.tables.engagement_notices.filter((row) => !String(row.dedupe_key).startsWith("standings-check:"));
    };
    /** Il calcolo delle schermate, chiamato come fa la pagina della lega. */
    const live = async (league: string, teams: number) => (await standingsFor(
      createAdminSupabase(),
      { id: league, seasonId: SEASON, startMatchday: 1 },
      Array.from({ length: teams }, (_, index) => ({ fantasyTeamId: teamId(league, index), userId: `${league}-user-${index}`, teamName: `Squadra ${String(index).padStart(5, "0")}`, displayName: "" })),
      fake.tables.gameweeks as unknown as Parameters<typeof standingsFor>[3],
      Date.now(),
      new Set<number>(),
    )).rows;
    const mismatches = async (league: string, teams: number) => (await live(league, teams)).filter((row) => {
      const kept = standingOf(league, Number(row.fantasyTeamId.slice(-5)));
      return !kept || kept.rank !== row.rank || kept.points !== row.points || kept.played !== row.played
        || kept.skipped !== row.skipped || kept.average !== row.average || kept.best !== row.best || kept.entry_points !== row.entryPoints;
    }).length;

    // --- Tabelle non ancora create: nessuna scrittura e nessun errore
    const without = await run();
    await stale.markLeagueStandingsStale([SMALL]);
    check("Senza le tabelle il giro si ferma e non scrive niente",
      without.skipped !== null && fake.writes().every((call) => call.table === "rpc/mark_league_standings_stale")
      && !said.some((line) => line.includes("Classifiche salvate")), `${without.skipped}; ${fake.writes().map((call) => call.table).join()}`);

    installFunctions(fake);

    // --- Dal PC il giro non parte
    const beforeLocal = fake.calls.length;
    check("Dal PC il giro automatico non legge e non scrive", await saved.refreshSavedStandingsSafely(Date.now() + 60_000) === null && fake.calls.length === beforeLocal);
    check("Senza tempo rimasto non si comincia", (await run(-1)).saved === 0 && fake.calls.length === beforeLocal);

    // --- Primo riempimento
    const first = await run();
    check("Il primo giro segna e salva tutte le leghe", first.marked === 2 && first.saved === 2 && first.failed === 0, JSON.stringify(first));
    check("La classifica salvata coincide con le schermate (lega piccola)", rowsOf("league_standings", SMALL).length === 4 && await mismatches(SMALL, 4) === 0);
    check("Oltre mille squadre: salvate tutte e uguali alle schermate",
      rowsOf("league_standings", BIG).length === BIG_TEAMS && rowsOf("league_week_scores", BIG).length === BIG_TEAMS * 3 && await mismatches(BIG, BIG_TEAMS) === 0,
      `${rowsOf("league_standings", BIG).length} squadre, ${rowsOf("league_week_scores", BIG).length} punteggi`);
    const week = (index: number, number: number) => rowsOf("league_week_scores", SMALL).find((row) => row.fantasy_team_id === teamId(SMALL, index) && row.gameweek_id === weekId(number));
    check("Punteggi di giornata: valore, formazione d'ufficio, chi non ha schierato",
      week(0, 2)?.points === voteOf(0, 2) && week(0, 2)?.fielded === true && week(0, 2)?.office === false
      && week(1, 2)?.office === true && week(3, 2) === undefined && week(2, 1) === undefined,
      JSON.stringify([week(0, 2), week(1, 2)]));
    check("Lo stato dice fino a quale giornata", stateOf(SMALL)?.through_matchday === 3 && stateOf(SMALL)?.computed_version === stateOf(SMALL)?.requested_version);

    // --- Niente di nuovo: si confronta soltanto
    let from = fake.calls.length;
    const quiet = await run();
    check("Se non cambia niente non si ricalcola: si confronta", quiet.marked === 0 && quiet.saved === 0 && quiet.checked === 2 && quiet.different === 0 && savesSince(from) === 0, JSON.stringify(quiet));
    const again = await run();
    check("I confronti si fanno una volta all'ora", again.checked === 0 && again.saved === 0, JSON.stringify(again));

    // --- Voti corretti: l'impronta della stagione cambia
    fake.tables.player_gameweek_stats.find((row) => row.id === "stat-1-0")!.voto = 9;
    fake.tables.vote_imports[0].payload_hash = "hash-1-corretto";
    const corrected = await run();
    check("Voti corretti: tutte le leghe si ricalcolano", corrected.marked === 2 && corrected.saved === 2 && week(0, 1)?.points === 9 && await mismatches(SMALL, 4) === 0, JSON.stringify(corrected));

    // --- Il passaggio a «definitiva» non cambia i punti
    fake.tables.gameweeks[0].status = "final";
    check("Una giornata che diventa definitiva non fa ricalcolare", (await run()).marked === 0);

    // --- Una giornata riaperta: i suoi punteggi salvati spariscono
    fake.tables.gameweeks[2].status = "locked";
    const reopened = await run();
    check("Giornata senza più punti ufficiali: righe tolte e classifica aggiornata",
      reopened.saved === 2 && !fake.tables.league_week_scores.some((row) => row.gameweek_id === weekId(3)) && await mismatches(SMALL, 4) === 0 && stateOf(SMALL)?.through_matchday === 2,
      JSON.stringify(reopened));
    const underway = (await live(SMALL, 4)).find((row) => row.fantasyTeamId === teamId(SMALL, 0));
    check("La giornata non ancora calcolata non entra in giornate, media e punti",
      underway?.played === 2 && underway.points === 9 + voteOf(0, 2) && underway.average === (9 + voteOf(0, 2)) / 2,
      JSON.stringify(underway));
    fake.tables.gameweeks[2].status = "scored";
    const closed = await run();
    check("Tornata com'era, si ricalcola di nuovo", closed.marked === 2 && week(0, 3)?.points === voteOf(0, 3), JSON.stringify(closed));

    // --- Un cambiamento che nessuno ha segnato: il confronto se ne accorge
    fake.tables.player_gameweek_stats.find((row) => row.id === "stat-2-0")!.voto = 10;
    dropChecks();
    said.length = 0;
    const missed = await run();
    const traces = () => fake.tables.engagement_notices.filter((row) => String(row.dedupe_key).startsWith("standings-diff:"));
    check("Differenza non segnata: trovata, annotata e avvisata",
      missed.checked === 2 && missed.different === 2 && traces().length === 2 && said.some((line) => line.includes("classifica salvata diversa")),
      `${JSON.stringify(missed)}; ${traces().length} tracce`);
    const healed = await run();
    check("La lega diversa viene ricalcolata al giro dopo", healed.saved === 2 && await mismatches(SMALL, 4) === 0, JSON.stringify(healed));
    check("L'avviso dice cosa è diverso", said.some((line) => /Squadra 00000: salvati/.test(line)) && said.some((line) => /giornata 2: \d+ punteggi diversi/.test(line)));

    // --- Squadra tolta da una lega: segnata subito
    const versionBefore = stateOf(SMALL)!.requested_version;
    await removeParticipant(`${SMALL}-user-0`, SMALL, teamId(SMALL, 1));
    check("Togliere una squadra segna la lega", stateOf(SMALL)!.requested_version === versionBefore + 1);
    const removed = await run();
    check("La squadra tolta esce dalla classifica salvata",
      removed.saved === 1 && rowsOf("league_standings", SMALL).length === 3 && !rowsOf("league_week_scores", SMALL).some((row) => row.fantasy_team_id === teamId(SMALL, 1)),
      JSON.stringify(removed));

    // --- Una lega che va in errore non ferma le altre e resta da rifare
    fake.tables.private_leagues.push({ ...fake.tables.private_leagues[0], id: LATE, name: "Nome nuova" });
    await stale.markLeagueStandingsStale([BIG, LATE]);
    const weekScores = fake.rpc.save_league_week_scores;
    fake.rpc.save_league_week_scores = (args, tables) => {
      if (args.p_league_id === BIG) throw new Error("guasto di prova");
      return weekScores(args, tables);
    };
    const broken = await run();
    check("Un errore su una lega non ferma le altre",
      broken.failed === 1 && broken.saved === 1 && stateOf(BIG)!.computed_version < stateOf(BIG)!.requested_version && stateOf(LATE)!.computed_version > 0,
      JSON.stringify(broken));
    fake.rpc.save_league_week_scores = weekScores;
    stateOf(BIG)!.claimed_until = Date.now() - 1;
    check("Passata l'attesa, la lega fallita si rifà", (await run()).saved === 1 && stateOf(BIG)!.computed_version === stateOf(BIG)!.requested_version);

    // --- Il ricalcolo dei punti fallisce: non si salva il ripiego
    await stale.markLeagueStandingsStale([SMALL]);
    const stats = fake.tables.player_gameweek_stats;
    delete fake.tables.player_gameweek_stats;
    from = fake.calls.length;
    const noVotes = await run();
    check("Senza i voti non si salva una classifica di ripiego", noVotes.failed === 1 && noVotes.saved === 0 && savesSince(from) === 0, JSON.stringify(noVotes));
    fake.tables.player_gameweek_stats = stats;

    check("Scritture solo nelle tabelle nuove e nelle annotazioni",
      fake.writes().every((call) => /^(rpc\/(mark|claim|save)_|league_week_scores$|engagement_notices$|private_league_members$)/.test(call.table)),
      [...new Set(fake.writes().map((call) => call.table))].join());
  } finally {
    console.info = log;
    await fake.stop();
  }
  return { total, passed: total - failures.length, failures };
}

runSavedStandingsChecks().then((result) => {
  console.log(`Classifiche salvate: ${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
}).catch((error: unknown) => {
  console.log("Classifiche salvate: FAILED 0/1");
  console.log(`- ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
