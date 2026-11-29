// Scontri diretti: il calendario fa incontrare tutte le squadre, e chi entra, esce o cancella
// l'account non cambia le sfide già giocate. Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";
import {
  freezeCalendar,
  matchdayPairing,
  newH2hCalendar,
  parseH2hCalendar,
  roundRobin,
  ROUND_ROBIN_FROM,
} from "../lib/h2h";
import { headToHeadPoints, parseLeagueRules } from "../lib/league-rules";
import { buildOfficialRegulation } from "../lib/rules/official-regulation";

const SEASON = "00000091-0000-4000-8000-000000000000";
const LEAGUE = "00000002-0000-4000-8000-000000000000";
const STARTERS = ["GK1", "DEF1", "DEF2", "DEF3", "DEF4", "MID1", "MID2", "MID3", "FWD1", "FWD2", "FWD3"];
/** Il voto di tutti gli undici nelle giornate 1 e 2. */
const VOTES: Record<string, number[]> = { A: [7.5, 6], B: [6, 7.5], C: [6.5, 5], D: [5, 7] };
const teamId = (team: string) => `team-${team}`;
const userId = (team: string) => `user-${team}`;

function seed(): Tables {
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 11, bonus_malus: {}, captain_modifier: [{ min_inclusive: 0, points: 0 }], double_captain_malus: false } }],
    seasons: [{ id: SEASON, code: "2026-27", status: "running", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    competitions: [{ id: "competition-1", code: "serie_a" }],
    competition_translations: [{ competition_id: "competition-1", locale: "it", name: "Serie A" }],
    gameweeks: [1, 2, 3, 4].map((number) => ({
      id: `gw-${number}`, season_id: SEASON, number,
      status: number < 3 ? "final" : number === 3 ? "open" : "scheduled",
      deadline_at: number < 3 ? `2026-09-0${number}T14:00:00.000Z` : `2099-09-0${number}T14:00:00.000Z`,
    })),
    private_leagues: [{
      id: LEAGUE, name: "Scontri", season_id: SEASON, owner_user_id: userId("A"), join_code: "SCONTRI2",
      settings: { format: "h2h", defenseEnabled: false, captainEnabled: false, cleanSheetEnabled: false, h2h: { since: 1, frozen: [], gone: {} } },
      competition_format: "h2h", start_matchday: 1, end_matchday: 4, is_sandbox: false,
    }],
    private_league_members: Object.keys(VOTES).map((team) => ({ private_league_id: LEAGUE, fantasy_team_id: teamId(team) })),
    fantasy_teams: Object.keys(VOTES).map((team) => ({ id: teamId(team), season_id: SEASON, user_id: userId(team), name: `Squadra ${team}`, is_sandbox: false })),
    profiles: [...Object.keys(VOTES), "E"].map((team) => ({ id: userId(team), display_name: `utente_${team}`, platform_role: "member" })),
    players: [], player_registrations: [], roster_stints: [], lineups: [], lineup_slots: [], player_gameweek_stats: [],
    real_matches: [], team_gameweek_scores: [], lineup_player_scores: [], vote_imports: [], league_delegates: [],
    league_regulations: [], league_feed: [], league_badges: [], live_rank_snapshots: [], checkpoint_moves: [], roster_checkpoint_uses: [],
    user_notices: [], push_subscriptions: [], device_push_tokens: [], admin_audit_logs: [],
  };
  for (const [team, votes] of Object.entries(VOTES)) {
    for (const short of STARTERS) {
      const id = `${team}-${short}`;
      tables.players.push({ id, full_name: id });
      tables.player_registrations.push({ id: `reg-${id}`, player_id: id, season_id: SEASON, role: short.slice(0, -1), club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
      tables.roster_stints.push({ id: `stint-${id}`, fantasy_team_id: teamId(team), player_id: id, active_from_gameweek: 1, active_until_gameweek: null });
    }
    votes.forEach((vote, index) => {
      const gameweek = `gw-${index + 1}`;
      const lineup = `lineup-${team}-${index + 1}`;
      tables.lineups.push({ id: lineup, fantasy_team_id: teamId(team), gameweek_id: gameweek, origin: "user", status: "locked" } as Row);
      STARTERS.forEach((short, order) => {
        tables.lineup_slots.push({ lineup_id: lineup, player_id: `${team}-${short}`, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: order + 1 });
        tables.player_gameweek_stats.push({
          id: `stat-${team}-${short}-${gameweek}`, gameweek_id: gameweek, player_id: `${team}-${short}`, voto: vote,
          goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0, postponed: false,
        });
      });
    });
  }
  return tables;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export async function runH2hChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  // --- Il calendario, senza database
  for (const size of [2, 3, 4, 5, 6, 7, 8, 10, 12, 20]) {
    const teams = LETTERS.slice(0, size);
    const rounds = size % 2 === 0 ? size - 1 : size;
    const met = new Map<string, number>();
    let tidy = true;
    for (let matchday = 1; matchday <= rounds; matchday += 1) {
      const { pairs, bye } = roundRobin(teams, matchday);
      const seen = [...pairs.flatMap((pair) => [pair.home, pair.away]), ...(bye ? [bye] : [])];
      if (seen.length !== size || new Set(seen).size !== size || Boolean(bye) !== (size % 2 === 1)) tidy = false;
      for (const pair of pairs) {
        const key = [pair.home, pair.away].sort().join("-");
        met.set(key, (met.get(key) ?? 0) + 1);
      }
    }
    check(`${size} squadre: in ${rounds} giornate ognuna incontra tutte, una volta`, tidy && met.size === (size * (size - 1)) / 2 && [...met.values()].every((count) => count === 1), `${met.size} sfide diverse`);
  }
  const season = new Map<string, number>();
  for (let matchday = 1; matchday <= 38; matchday += 1) {
    for (const pair of roundRobin(LETTERS.slice(0, 8), matchday).pairs) {
      if (pair.home === "A" || pair.away === "A") {
        const other = pair.home === "A" ? pair.away : pair.home;
        season.set(other, (season.get(other) ?? 0) + 1);
      }
    }
  }
  check("Una stagione a 8 squadre: 7 avversari, ciascuno 5 o 6 volte", season.size === 7 && [...season.values()].every((count) => count === 5 || count === 6), JSON.stringify([...season]));
  check("Un ordine diverso dell'elenco non cambia le sfide", JSON.stringify(roundRobin(["C", "A", "B", "D"], 5)) === JSON.stringify(roundRobin(["A", "B", "C", "D"], 5)));
  check("Le leghe di prima tengono il vecchio abbinamento fino al cambio", parseH2hCalendar(undefined).since === ROUND_ROBIN_FROM
    && JSON.stringify(matchdayPairing(parseH2hCalendar(undefined), ["a", "b", "c", "d"], 3).pairs) === JSON.stringify([{ home: "c", away: "d" }, { home: "a", away: "b" }])
    && newH2hCalendar().since === 1);
  const frozen = freezeCalendar(newH2hCalendar(), ["A", "B", "C", "D"], 1, 5);
  const before = [1, 2, 3, 4, 5].map((matchday) => JSON.stringify(matchdayPairing(newH2hCalendar(), ["A", "B", "C", "D"], matchday)));
  const after = [1, 2, 3, 4, 5].map((matchday) => JSON.stringify(matchdayPairing(frozen!, ["0", "A", "B", "D"], matchday)));
  check("Giornate congelate: identiche anche se cambiano le squadre", JSON.stringify(before) === JSON.stringify(after));
  check("Le giornate successive usano le squadre di oggi", matchdayPairing(frozen!, ["A", "B"], 6).pairs.length === 1);
  check("Congelare due volte non cambia niente", freezeCalendar(frozen!, ["A", "B"], 1, 5) === null);
  const erased = { ...freezeCalendar(newH2hCalendar(), ["A", "B"], 1, 1)!, gone: { B: { "1": 80 } } };
  const awarded = headToHeadPoints(["A"], 1, new Map([["A", 70]]), undefined, erased);
  check("Contro una squadra cancellata il risultato resta quello", awarded.get("A") === 0, JSON.stringify([...awarded]));

  const withBands = buildOfficialRegulation("Prova", parseLeagueRules({ format: "h2h" }));
  const withoutBands = buildOfficialRegulation("Prova", parseLeagueRules({ format: "h2h", goalBands: [] }));
  check("Regolamento: con le soglie parla di gol, senza dice che vince chi fa più fantapunti", withBands.includes("diventano gol con le soglie") && !withBands.includes("vince chi fa più fantapunti") && withoutBands.includes("vince chi fa più fantapunti") && !withoutBands.includes("diventano gol"));
  const plain = headToHeadPoints(["A", "B"], 1, new Map([["A", 70.5], ["B", 70]]), []);
  check("Senza soglie basta mezzo punto per vincere", plain.get("A") === 3 && plain.get("B") === 0, JSON.stringify([...plain]));

  // --- Sul finto database, con le funzioni vere di ingresso e uscita
  const fake = new FakeSupabase(seed());
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) delete process.env[name];

  try {
    const { computeLeagueSnapshot } = await import("../lib/server/saved-standings");
    const { joinLeague, removeParticipant } = await import("../lib/server/leagues");
    const { deleteOwnAccount } = await import("../lib/server/platform-users");
    const { loadH2hFixtures } = await import("../lib/server/h2h-fixtures");
    const { createAdminSupabase } = await import("../lib/supabase/admin");

    const table = async () => new Map((await computeLeagueSnapshot(createAdminSupabase(), LEAGUE))!.rows.map((row) => [row.teamName, row.points]));
    const played = async () => {
      const weeks = await Promise.all([1, 2].map((matchday) => loadH2hFixtures(userId("A"), LEAGUE, matchday)));
      return weeks.map((week) => week.matches.map((match) => `${match.home.id}:${match.home.points} ${match.away.id}:${match.away.points}`).join(" | ")).join(" // ");
    };
    const same = (names: string[], left: Map<string, number>, right: Map<string, number>) => names.every((team) => left.get(`Squadra ${team}`) === right.get(`Squadra ${team}`));
    const show = (map: Map<string, number>) => JSON.stringify([...map]);

    const start = await table();
    const startMatches = await played();
    check("Prima di ogni cambio la classifica assegna punti partita", start.size === 4 && [...start.values()].reduce((sum, value) => sum + value, 0) >= 8, show(start));

    await joinLeague(userId("E"), "e@prova.test", "SCONTRI2");
    // Il database vero mette `is_sandbox = false` da solo; il finto no.
    for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
    const joined = await table();
    check("Entra una squadra: i punti di chi c'era non cambiano", joined.size === 5 && same(["A", "B", "C", "D"], start, joined), `${show(start)} → ${show(joined)}`);
    check("Entra una squadra: le sfide giocate restano le stesse", await played() === startMatches, await played());
    const next = await loadH2hFixtures(userId("A"), LEAGUE, 3);
    check("Dalla giornata da giocare il nuovo è in calendario", next.matches.length === 2 && next.bye !== null && next.matches.every((match) => match.home.points === null), JSON.stringify(next.matches.length));
    check("Il calendario personale copre tutte le giornate", next.mine.map((week) => week.number).join() === "1,2,3,4" && next.mine[0].points !== null && next.mine[2].points === null, JSON.stringify(next.mine));
    const newcomer = await loadH2hFixtures(userId("E"), LEAGUE, 3);
    check("Chi è entrato dopo non ha sfide nelle giornate di prima", newcomer.mine.map((week) => week.number).join() === "3,4", JSON.stringify(newcomer.mine));

    await removeParticipant(userId("A"), LEAGUE, teamId("C"));
    const removed = await table();
    check("Esce una squadra: i punti degli altri non cambiano", removed.size === 4 && same(["A", "B", "D"], start, removed), `${show(start)} → ${show(removed)}`);
    check("Esce una squadra: le sfide giocate restano le stesse", await played() === startMatches, await played());
    const withName = await loadH2hFixtures(userId("A"), LEAGUE, 1);
    check("Chi è uscito resta con il suo nome nelle sfide giocate", withName.matches.some((match) => [match.home.name, match.away.name].includes("Squadra C")));

    // La cancellazione dell'utente dal servizio di accesso qui non esiste: contano i dati di gioco.
    await deleteOwnAccount(userId("D")).catch(() => undefined);
    const gone = await table();
    check("Account cancellato: i punti degli altri non cambiano", !fake.tables.fantasy_teams.some((team) => team.id === teamId("D")) && same(["A", "B"], start, gone), `${show(start)} → ${show(gone)}`);
    const stored = (fake.tables.private_leagues[0].settings as { h2h: { gone: Record<string, Record<string, number>> }; format: string });
    check("Di chi è cancellato restano solo i fantapunti, e le altre impostazioni sono intatte", Object.keys(stored.h2h.gone[teamId("D")] ?? {}).join() === "1,2" && stored.format === "h2h", JSON.stringify(stored.h2h.gone));
    const anonymous = await loadH2hFixtures(userId("A"), LEAGUE, 2);
    check("Nelle vecchie sfide compare «Squadra eliminata»", anonymous.matches.some((match) => [match.home.name, match.away.name].includes("Squadra eliminata")), JSON.stringify(anonymous.matches));
  } finally {
    await fake.stop();
  }
  return { total, passed: total - failures.length, failures };
}

runH2hChecks().then((result) => {
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
}).catch((error: unknown) => {
  console.log(`- ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  console.log("FAILED 0/1");
  process.exit(1);
});
