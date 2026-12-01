// Premi di giornata in bacheca: ogni lega premia solo le sue squadre, una volta sola.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Tables } from "./fake-supabase";

const SEASON = "season-1";
const WEEK = "gw-13";

/** Bonus dei titolari e della panchina di ogni squadra. */
const TEAMS: { id: string; name: string; starter: Record<string, number>; bench: Record<string, number> }[] = [
  { id: "team-A", name: "Alfa", starter: { goals: 2 }, bench: {} },
  { id: "team-B", name: "Beta", starter: { goals: 1 }, bench: { goals: 1 } },
  { id: "team-C", name: "Gamma", starter: { goals: 3 }, bench: {} },
  { id: "team-D", name: "Delta", starter: { own_goals: 1 }, bench: { assists: 1 } },
];

function stat(playerId: string, extra: Record<string, number>) {
  return {
    id: `stat-${playerId}`, gameweek_id: WEEK, player_id: playerId, voto: 6, goals: 0, assists: 0, yellow_cards: 0, red_cards: 0,
    penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, ...extra,
  };
}

function seed(): Tables {
  const league = (id: string, from: number) => ({ id, season_id: SEASON, settings: {}, competition_format: "classic", start_matchday: from, end_matchday: 38 });
  return {
    gameweeks: [{ id: WEEK, season_id: SEASON, number: 13, status: "locked" }],
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 11, bonus_malus: { goal: 3, assist: 1, own_goal: -2 }, captain_modifier: [{ min_inclusive: -100, points: 0 }] } }],
    seasons: [{ id: SEASON, ruleset_id: "ruleset-1" }],
    player_registrations: TEAMS.flatMap((team) => [1, 2].map((index) => ({
      id: `reg-${team.id}-${index}`, player_id: `${team.id}-${index}`, season_id: SEASON, role: "MID", club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null,
    }))),
    real_matches: [],
    fantasy_teams: TEAMS.map((team) => ({ id: team.id, season_id: SEASON, name: team.name })),
    // La lega 3 comincia dopo la giornata 13.
    private_leagues: [league("league-1", 1), league("league-2", 1), league("league-3", 20)],
    private_league_members: [
      ...["team-A", "team-B"].map((team) => ({ private_league_id: "league-1", fantasy_team_id: team })),
      ...["team-C", "team-D"].map((team) => ({ private_league_id: "league-2", fantasy_team_id: team })),
      ...["team-A", "team-C"].map((team) => ({ private_league_id: "league-3", fantasy_team_id: team })),
    ],
    lineups: TEAMS.map((team) => ({ id: `lineup-${team.id}`, fantasy_team_id: team.id, gameweek_id: WEEK })),
    lineup_slots: TEAMS.flatMap((team) => [
      { lineup_id: `lineup-${team.id}`, player_id: `${team.id}-1`, is_starter: true },
      { lineup_id: `lineup-${team.id}`, player_id: `${team.id}-2`, is_starter: false },
    ]),
    player_gameweek_stats: TEAMS.flatMap((team) => [stat(`${team.id}-1`, team.starter), stat(`${team.id}-2`, team.bench)]),
    league_badges: [],
    league_feed: [],
  };
}

export async function runWeekPrizeChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  const tables = seed();
  const fake = new FakeSupabase(tables);
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "ALLOW_REAL_NOTIFICATIONS"]) delete process.env[name];

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = input instanceof Request ? input.url : String(input);
    if (!target.startsWith(url)) throw new Error("Rete non permessa nella prova.");
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const { awardWeekBadges } = await import("../lib/server/engagement-tick");
    check("Giornata non calcolata: nessun premio", await awardWeekBadges(WEEK) === 0 && fake.writes().length === 0);

    tables.gameweeks[0].status = "scored";
    const awarded = await awardWeekBadges(WEEK);
    const of = (league: string) => tables.league_badges.filter((row) => row.league_id === league);
    const winner = (league: string, kind: string) => of(league).find((row) => row.kind === kind)?.fantasy_team_id;
    check("Prima lega: premia le sue squadre", winner("league-1", "re_bonus") === "team-A" && winner("league-1", "pollo") === "team-B", JSON.stringify(of("league-1")));
    check("Seconda lega: premia le sue squadre",
      winner("league-2", "re_bonus") === "team-C" && winner("league-2", "pollo") === "team-D" && winner("league-2", "rigorista") === "team-D", JSON.stringify(of("league-2")));
    check("Nessun premio a squadre di un'altra lega", of("league-1").every((row) => row.fantasy_team_id === "team-A" || row.fantasy_team_id === "team-B"));
    check("La lega che comincia dopo non riceve premi", of("league-3").length === 0 && !tables.league_feed.some((row) => row.league_id === "league-3"));
    check("Il totale conta tutti i premi", awarded === tables.league_badges.length && awarded === 5, `${awarded}`);
    const news = (league: string) => tables.league_feed.filter((row) => row.league_id === league);
    check("Ogni lega ha le sue notizie in bacheca", news("league-1").length === 3 && news("league-2").length === 4, `${news("league-1").length} e ${news("league-2").length}`);

    const feed = tables.league_feed.length;
    check("Seconda volta: niente doppioni", await awardWeekBadges(WEEK) === 0 && tables.league_badges.length === 5 && tables.league_feed.length === feed, `${tables.league_badges.length}`);

    // Una lega senza premi (per esempio non riuscita al primo giro) si completa, le altre restano.
    tables.league_badges.splice(0, tables.league_badges.length, ...tables.league_badges.filter((row) => row.league_id !== "league-2"));
    check("Una lega rimasta senza si completa da sola", await awardWeekBadges(WEEK) === 3 && of("league-1").length === 2 && of("league-2").length === 3);
  } finally {
    globalThis.fetch = realFetch;
    await fake.stop();
  }
  return { failures, total, passed: total - failures.length };
}

const direct = process.argv[1] && /test-week-prizes\.ts$/.test(process.argv[1].replace(/\\/g, "/"));
if (direct) {
  runWeekPrizeChecks().then((result) => {
    console.log(`Premi di giornata: ${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
    for (const failure of result.failures) console.log(`- ${failure}`);
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
