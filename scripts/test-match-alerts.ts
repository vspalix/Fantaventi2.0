// Avvisi di partita: bonus e sorpassi appena una lettura salva i voti.
// Finto Supabase in memoria e finto invio: nessun database vero, nessuna rete, nessuna notifica.
import { FakeSupabase, type Tables } from "./fake-supabase";
import { bonusAlerts, isBonusEvent, overtakes } from "../lib/engagement/live-board";
import type { sendPushToUsers } from "../lib/server/web-push";

const SEASON = "season-1";
const WEEK = "gw-13";
const NOW = new Date("2026-11-29T16:00:00.000Z");

/** Chi possiede cosa: u1 ha due squadre, in due leghe diverse. */
const TEAMS = [
  { id: "team-A", user: "u1", name: "Alfa", starters: ["p1", "p2"] },
  { id: "team-B", user: "u1", name: "Beta", starters: ["p1"] },
  { id: "team-C", user: "u2", name: "Gamma", starters: ["p1", "p3", "p5"] },
  { id: "team-D", user: "u3", name: "Delta", starters: ["p4"] },
];
const PLAYERS = ["p1", "p2", "p3", "p4", "p5", "p6"];

function vote(playerId: string, voto: number, extra: Record<string, number> = {}) {
  return {
    playerId, voto, goals: 0, assists: 0, yellowCards: 0, redCards: 0,
    penaltiesScored: 0, penaltiesMissed: 0, penaltiesSaved: 0, ownGoals: 0, goalsConceded: 0, ...extra,
  };
}

function seed(): Tables {
  const flat = { captainEnabled: false, defenseEnabled: false, cleanSheetEnabled: false };
  return {
    rulesets: [{ id: "ruleset-1", definition: {
      lineup_size: 11,
      bonus_malus: { goal: 3, assist: 1, yellow_card: -0.5, red_card: -1, own_goal: -2, goal_conceded: -1, penalty_saved: 3, penalty_missed: -3, penalty_scored: 3 },
      captain_modifier: [{ min_inclusive: 0, points: 0 }],
      double_captain_malus: false,
    } }],
    seasons: [{ id: SEASON, ruleset_id: "ruleset-1" }],
    gameweeks: [{ id: WEEK, season_id: SEASON, number: 13, status: "locked", deadline_at: "2026-11-27T19:45:00.000Z" }],
    fantasy_teams: TEAMS.map((team) => ({ id: team.id, season_id: SEASON, user_id: team.user, name: team.name })),
    private_leagues: [
      { id: "league-1", season_id: SEASON, settings: flat, competition_format: "classic", start_matchday: 1, end_matchday: 38 },
      { id: "league-2", season_id: SEASON, settings: flat, competition_format: "classic", start_matchday: 1, end_matchday: 38 },
      // Questa lega comincia dopo: niente sorpassi.
      { id: "league-3", season_id: SEASON, settings: flat, competition_format: "classic", start_matchday: 20, end_matchday: 38 },
    ],
    private_league_members: [
      { private_league_id: "league-1", fantasy_team_id: "team-A" },
      { private_league_id: "league-1", fantasy_team_id: "team-C" },
      { private_league_id: "league-2", fantasy_team_id: "team-B" },
      { private_league_id: "league-2", fantasy_team_id: "team-D" },
      { private_league_id: "league-3", fantasy_team_id: "team-A" },
      { private_league_id: "league-3", fantasy_team_id: "team-D" },
    ],
    players: PLAYERS.map((id) => ({ id, full_name: `Nome ${id}`, external_ref: `ref-${id}` })),
    player_registrations: PLAYERS.map((id) => ({
      id: `reg-${id}`, player_id: id, season_id: SEASON, role: "MID", club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null,
    })),
    roster_stints: [],
    lineups: TEAMS.map((team) => ({ id: `lineup-${team.id}`, fantasy_team_id: team.id, gameweek_id: WEEK, status: "locked" })),
    lineup_slots: TEAMS.flatMap((team) => [
      ...team.starters.map((playerId, index) => ({
        lineup_id: `lineup-${team.id}`, player_id: playerId, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: index + 1,
      })),
      // In panchina il gol non avvisa.
      ...(team.id === "team-D" ? [{ lineup_id: `lineup-${team.id}`, player_id: "p6", is_captain: false, is_vice_captain: false, is_starter: false, slot_order: 1 }] : []),
    ]),
    player_gameweek_stats: [],
    real_matches: [],
    vote_imports: [],
    notification_templates: [],
    engagement_notices: [],
    live_rank_snapshots: [],
    league_feed: [],
  };
}

type Sent = { users: string[]; title: string; body: string };

export async function runMatchAlertChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  // --- Regole pure
  const goal = { playerId: "p1", playerName: "Rossi", teamName: "", label: "gol" };
  check("20 squadre con lo stesso titolare: un solo avviso", bonusAlerts("g", Array.from({ length: 20 }, () => ({ userId: "u1", events: [goal] }))).length === 1);
  check("Il secondo gol è un avviso nuovo", bonusAlerts("g", [{ userId: "u1", events: [{ ...goal, label: "2 gol" }] }])[0]?.key === "bonus:g:u1:p1:2 gol");
  check("Bonus: gol, rigore segnato, assist e rigore parato", ["gol", "2 gol", "rigore segnato", "assist", "rigore parato"].every(isBonusEvent));
  check("Non bonus: autogol, rigore sbagliato e cartellini", !["autogol", "2 autogol", "rigore sbagliato", "ammonizione", "espulsione"].some(isBonusEvent));
  const spot = (teamId: string, points: number) => ({ teamId, points });
  check("Partire alla pari non è un sorpasso", overtakes([spot("a", 0), spot("b", 0)], [spot("a", 0), spot("b", 6)]).length === 0);
  check("Restare davanti non è un sorpasso", overtakes([spot("a", 10), spot("b", 5)], [spot("a", 12), spot("b", 11)]).length === 0);
  const passed = overtakes([spot("a", 10), spot("b", 5), spot("c", 4)], [spot("a", 10), spot("b", 11), spot("c", 20)]);
  check("Superato da due: si nomina chi ha più punti", passed.find((move) => move.teamId === "a")?.byTeamId === "c", JSON.stringify(passed));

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

  const sent: Sent[] = [];
  const send: typeof sendPushToUsers = async (users, payload) => {
    sent.push({ users: [...users].sort(), title: payload.title, body: payload.body });
    return { sent: users.length, skipped: 0, people: users.length };
  };

  try {
    const { sendMatchAlerts } = await import("../lib/server/engagement-tick");
    const { saveProvisionalVotes } = await import("../lib/server/provisional-votes");
    // p5 ha segnato in una partita di prima: non è tra i calciatori appena letti.
    const refs = ["p1", "p2", "p3", "p4", "p6"].map((id) => `ref-${id}`);
    await saveProvisionalVotes(WEEK, [
      vote("p1", 7, { goals: 1 }), vote("p2", 6), vote("p3", 6, { ownGoals: 1 }),
      vote("p4", 6, { penaltiesScored: 1 }), vote("p5", 7, { goals: 1 }), vote("p6", 7, { goals: 1 }),
    ]);
    const options = { now: NOW, send };

    let writes = fake.writes().length;
    await sendMatchAlerts(WEEK, refs, options);
    check("Sul PC, con gli invii finti: niente avvisi e niente scritture", sent.length === 0 && fake.writes().length === writes, `${sent.length} invii, ${fake.writes().length - writes} scritture`);

    process.env.ALLOW_REAL_NOTIFICATIONS = "true";
    await sendMatchAlerts(WEEK, refs, options);
    const goalAlert = sent.filter((item) => item.body === "Nome p1: gol.");
    check("Gol di un titolare: un solo invio, una volta per persona", goalAlert.length === 1 && goalAlert[0].users.join() === "u1,u2", JSON.stringify(goalAlert));
    check("Rigore segnato: parte l'avviso", sent.some((item) => item.body === "Nome p4: rigore segnato." && item.users.join() === "u3"), JSON.stringify(sent));
    check("Autogol, panchina e partite di prima: nessun avviso", sent.length === 2, sent.map((item) => item.body).join(" | "));
    check("Prima lettura: la classifica si salva senza sorpassi", tables.live_rank_snapshots.length === 4 && tables.league_feed.length === 0, `${tables.live_rank_snapshots.length} righe`);
    check("La lega che comincia dopo non conta", !tables.live_rank_snapshots.some((row) => row.league_id === "league-3"));

    sent.length = 0;
    await sendMatchAlerts(WEEK, refs, options);
    check("Seconda lettura uguale: nessun avviso ripetuto", sent.length === 0, sent.map((item) => item.body).join(" | "));

    // Alfa (p1 e p2) parte dietro Gamma (p1, p3, p5) e la supera con la nuova lettura di p2.
    const gamma = Number(tables.live_rank_snapshots.find((row) => row.fantasy_team_id === "team-C")?.points);
    const alfa = Number(tables.live_rank_snapshots.find((row) => row.fantasy_team_id === "team-A")?.points);
    check("Alla prima lettura Gamma è davanti ad Alfa", gamma > alfa, `${gamma} / ${alfa}`);
    await saveProvisionalVotes(WEEK, [vote("p2", 10, { assists: 5 })]);
    sent.length = 0;
    await sendMatchAlerts(WEEK, refs, options);
    check("Sorpasso: avvisa chi è stato superato e nomina chi lo ha fatto",
      sent.some((item) => item.users.join() === "u2" && item.body.startsWith("Alfa ti ha superato")), JSON.stringify(sent));
    check("Nuovo assist: avviso a chi ha il calciatore", sent.some((item) => item.body === "Nome p2: 5 assist." && item.users.join() === "u1"), JSON.stringify(sent));
    check("Il sorpasso compare in bacheca", tables.league_feed.length === 1 && tables.league_feed[0].league_id === "league-1", JSON.stringify(tables.league_feed));

    tables.notification_templates.push(
      { kind: "bonus", title: "Bonus", body: "{player}", enabled: false },
      { kind: "overtake", title: "Sorpasso", body: "{opponent}", enabled: false },
    );
    sent.length = 0;
    writes = fake.writes().length;
    await sendMatchAlerts(WEEK, refs, options);
    check("Interruttori spenti: niente avvisi e niente scritture", sent.length === 0 && fake.writes().length === writes);

    tables.notification_templates.length = 0;
    tables.gameweeks[0].status = "scored";
    await sendMatchAlerts(WEEK, refs, options);
    check("Giornata calcolata: nessun avviso", sent.length === 0);
  } finally {
    delete process.env.ALLOW_REAL_NOTIFICATIONS;
    globalThis.fetch = realFetch;
    await fake.stop();
  }
  return { failures, total, passed: total - failures.length };
}

const direct = process.argv[1] && /test-match-alerts\.ts$/.test(process.argv[1].replace(/\\/g, "/"));
if (direct) {
  runMatchAlertChecks().then((result) => {
    console.log(`Avvisi di partita: ${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
    for (const failure of result.failures) console.log(`- ${failure}`);
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
