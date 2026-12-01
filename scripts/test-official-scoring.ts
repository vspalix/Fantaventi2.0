// Il totale salvato dal calcolo ufficiale è quello di classifica: regole di lega, stesso ordine dei
// titolari. I premi di giornata guardano chi ha davvero giocato.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Tables } from "./fake-supabase";
import type { PlayerRole } from "../lib/types";

const SEASON = "season-1";
const WEEK = "gw-13";
const SHAPE: PlayerRole[] = ["GK", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "FWD", "FWD"];

type Player = { code: string; role: PlayerRole; voto: number | null; goals?: number };
type Team = { id: string; name: string; league: string | null; starters: Player[]; bench: Player[]; reversed?: boolean };

/** Un 4-4-2 con tutti 6: il capitano è il primo centrocampista. */
function eleven(missing: number[] = []): Player[] {
  return SHAPE.map((role, index) => ({ code: `s${String(index).padStart(2, "0")}`, role, voto: missing.includes(index) ? null : 6 }));
}

const TEAMS: Team[] = [
  { id: "team-C", name: "Clean", league: "league-clean", starters: eleven(), bench: [] },
  { id: "team-X", name: "Doppio", league: "league-x2", starters: eleven(), bench: [] },
  { id: "team-N", name: "Sola", league: null, starters: eleven(), bench: [] },
  // Due titolari senza voto e un cambio di modulo: l'ordine dei titolari decide chi entra.
  {
    id: "team-O", name: "Ordine", league: "league-order", starters: eleven([4, 8]), reversed: true,
    bench: [{ code: "t0", role: "MID", voto: 5 }, { code: "t1", role: "FWD", voto: 6 }, { code: "t2", role: "MID", voto: 7 }],
  },
  // Il panchinaro che segna entra: sono bonus presi in campo, non lasciati fuori.
  { id: "team-P", name: "Alfa", league: "league-prizes", starters: eleven([8]), bench: [{ code: "t0", role: "MID", voto: 6, goals: 1 }] },
  { id: "team-Q", name: "Zeta", league: "league-prizes", starters: eleven(), bench: [{ code: "t0", role: "MID", voto: 6, goals: 1 }] },
];

function seed(): Tables {
  const all = TEAMS.flatMap((team) => [...team.starters, ...team.bench].map((player) => ({ ...player, id: `${team.id}-${player.code}` })));
  const base = { captainEnabled: false, defenseEnabled: false };
  const settings: Record<string, Record<string, unknown>> = {
    "league-clean": base,
    "league-x2": { captainEnabled: true, captainMultiplier: 2, cleanSheetEnabled: false, defenseEnabled: false },
    "league-order": base,
    "league-prizes": base,
  };
  return {
    rulesets: [{ id: "ruleset-1", definition: {
      lineup_size: 11,
      bonus_malus: { goal: 3, assist: 1, yellow_card: -0.5, red_card: -1, own_goal: -2, goal_conceded: -1, penalty_saved: 3, penalty_missed: -3 },
      captain_modifier: [{ eq: 6, points: 0.5 }, { min_inclusive: -100, points: 0 }],
      double_captain_malus: false,
      empty_slot_points: 0,
    } }],
    seasons: [{ id: SEASON, ruleset_id: "ruleset-1" }],
    gameweeks: [{ id: WEEK, season_id: SEASON, number: 13, status: "locked", deadline_at: "2026-11-27T19:45:00.000Z" }],
    fantasy_teams: TEAMS.map((team) => ({ id: team.id, season_id: SEASON, user_id: `user-${team.id}`, name: team.name })),
    private_leagues: Object.entries(settings).map(([id, value]) => ({
      id, season_id: SEASON, settings: value, competition_format: "classic", start_matchday: 1, end_matchday: 38,
    })),
    private_league_members: TEAMS.flatMap((team) => (team.league ? [{ private_league_id: team.league, fantasy_team_id: team.id }] : [])),
    players: all.map((player) => ({ id: player.id, full_name: player.id, external_ref: `ref-${player.id}` })),
    player_registrations: all.map((player) => ({
      id: `reg-${player.id}`, player_id: player.id, season_id: SEASON, role: player.role, club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null,
    })),
    roster_stints: [],
    lineups: TEAMS.map((team) => ({ id: `lineup-${team.id}`, fantasy_team_id: team.id, gameweek_id: WEEK, status: "locked", origin: "user" })),
    lineup_slots: TEAMS.flatMap((team) => {
      const rows = [
        ...team.starters.map((player) => ({
          lineup_id: `lineup-${team.id}`, player_id: `${team.id}-${player.code}`, is_captain: player.code === "s05", is_vice_captain: player.code === "s06", is_starter: true, slot_order: 0,
        })),
        ...team.bench.map((player, index) => ({
          lineup_id: `lineup-${team.id}`, player_id: `${team.id}-${player.code}`, is_captain: false, is_vice_captain: false, is_starter: false, slot_order: index + 1,
        })),
      ];
      // Il database può restituire le righe in qualunque ordine.
      return team.reversed ? rows.reverse() : rows;
    }),
    player_gameweek_stats: all.map((player) => ({
      id: `stat-${player.id}`, gameweek_id: WEEK, player_id: player.id, voto: player.voto, goals: player.goals ?? 0, assists: 0, yellow_cards: 0, red_cards: 0,
      penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0,
    })),
    real_matches: [],
    vote_imports: [],
    team_gameweek_scores: [],
    lineup_player_scores: [],
    league_badges: [],
    league_feed: [],
  };
}

export async function runOfficialScoringChecks() {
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
    const { previewProvisional, scoreOfficialGameweek } = await import("../lib/server/live-score");
    const { fantasyPointsForLeague } = await import("../lib/server/league-scores");
    const { awardWeekBadges } = await import("../lib/server/engagement-tick");

    const live = await previewProvisional(WEEK);
    const livePoints = (team: string) => live.scores.find((score) => score.fantasyTeamId === team)?.provisionalTotal;
    check("Diretta: imbattibilità della lega nel parziale salvabile", livePoints("team-C") === 67, `${livePoints("team-C")}`);

    await scoreOfficialGameweek(WEEK);
    const saved = (team: string) => Number(tables.team_gameweek_scores.find((row) => row.fantasy_team_id === team)?.total);
    check("Imbattibilità della lega nel totale salvato", saved("team-C") === 67, `${saved("team-C")}`);
    check("Capitano ×2 della lega nel totale salvato", saved("team-X") === 72, `${saved("team-X")}`);
    check("Senza lega: regolamento di stagione", saved("team-N") === 66.5, `${saved("team-N")}`);
    check("Titolari in ordine di calciatore, qualunque ordine dia il database", saved("team-O") === 67, `${saved("team-O")}`);
    const keeper = tables.lineup_player_scores.find((row) => row.player_id === "team-C-s00");
    check("Il bonus del portiere resta nel dettaglio salvato", Number(keeper?.bonus_points) === 1, JSON.stringify(keeper));

    for (const team of TEAMS.filter((item) => item.league)) {
      const points = await fantasyPointsForLeague(team.league as string, SEASON, [team.id], [{ id: WEEK, number: 13 }]);
      check(`${team.name}: salvato uguale alla classifica`, points.get(`${team.id}:${WEEK}`) === saved(team.id), `${points.get(`${team.id}:${WEEK}`)} e ${saved(team.id)}`);
    }

    tables.gameweeks[0].status = "scored";
    await awardWeekBadges(WEEK);
    const badge = (kind: string) => tables.league_badges.find((row) => row.league_id === "league-prizes" && row.kind === kind);
    check("Re dei Bonus: contano anche i subentrati", badge("re_bonus")?.fantasy_team_id === "team-P" && String(badge("re_bonus")?.detail).includes("3 punti"), JSON.stringify(badge("re_bonus")));
    check("Pollo: solo chi ha lasciato fuori davvero", badge("pollo")?.fantasy_team_id === "team-Q", JSON.stringify(badge("pollo")));
  } finally {
    globalThis.fetch = realFetch;
    await fake.stop();
  }
  return { failures, total, passed: total - failures.length };
}

const direct = process.argv[1] && /test-official-scoring\.ts$/.test(process.argv[1].replace(/\\/g, "/"));
if (direct) {
  runOfficialScoringChecks().then((result) => {
    console.log(`Punteggi salvati e premi: ${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
    for (const failure of result.failures) console.log(`- ${failure}`);
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
