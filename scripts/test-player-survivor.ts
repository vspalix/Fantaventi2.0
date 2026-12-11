// Player Survivor: regole, lettura dei dati e un torneo intero su un finto database.
import { pathToFileURL } from "node:url";
import { apiSeason, matchPlayer, matchReady, playerNumbers } from "../lib/player-survivor/pitch";
import { choiceProblem, hasFourth, isHit, pickOutcome, winnersAfter, type Role } from "../lib/player-survivor/rules";
import { FakeSupabase, type Tables } from "./fake-supabase";

const SEASON = "season-1";
const DAY = 86_400_000;

function tables(): Tables {
  const clubs = [{ id: "c1", code: "uno" }, { id: "c2", code: "due" }];
  const future = Date.now() + 30 * DAY;
  const weeks = [1, 2, 3].map((number) => ({ id: `w${number}`, season_id: SEASON, number, deadline_at: new Date(future + number * 7 * DAY).toISOString() }));
  // Per ogni ruolo sei calciatori: tre per club.
  const players = (["DEF", "MID", "FWD"] as Role[]).flatMap((role) => Array.from({ length: 6 }, (_, index) => ({ id: `${role}${index + 1}`, role, club: index % 2 ? "c2" : "c1" })));
  return {
    seasons: [{ id: SEASON, code: "2026-27", status: "active", is_sandbox: false, starts_on: "2026-08-01" }],
    clubs,
    season_clubs: clubs.map((club) => ({ season_id: SEASON, club_id: club.id })),
    club_translations: clubs.map((club) => ({ club_id: club.id, locale: "it", name: club.code, short_name: club.code })),
    gameweeks: weeks,
    real_matches: weeks.map((week) => ({ id: `m-${week.id}`, gameweek_id: week.id, home_club_id: "c1", away_club_id: "c2", kickoff_at: week.deadline_at, status: "scheduled", home_goals: null, away_goals: null, postponed: false, hold_status: "none" })),
    players: players.map((player) => ({ id: player.id, full_name: player.id })),
    player_registrations: players.map((player) => ({ id: `r-${player.id}`, season_id: SEASON, player_id: player.id, club_id: player.club, role: player.role, effective_from_gameweek: 1, effective_to_gameweek: null })),
    profiles: ["anna", "bruno"].map((name) => ({ id: name, display_name: name })),
    ps_tournaments: [],
    ps_turns: [],
    ps_entries: [],
    ps_picks: [],
    ps_results: [],
  };
}

export async function runPlayerSurvivorChecks() {
  const cases: { name: string; pass: boolean; detail: string }[] = [];
  const check = (name: string, got: unknown, want: unknown) => cases.push({ name, pass: JSON.stringify(got) === JSON.stringify(want), detail: JSON.stringify(got) });

  // ---------- Regole ----------
  const none = { goals: 0, cards: 0, shots: 0 };
  check("Un tiro basta al difensore", isHit("DEF", { ...none, shots: 1 }), true);
  check("Un tiro non basta all'attaccante", isHit("FWD", { ...none, shots: 1 }), false);
  check("Due tiri bastano all'attaccante", isHit("FWD", { ...none, shots: 2 }), true);
  check("Gol o cartellino bastano all'attaccante", [isHit("FWD", { ...none, goals: 1 }), isHit("FWD", { ...none, cards: 1 })], [true, true]);
  check("La quarta si guadagna con tre su tre", hasFourth([1, 2, 3].map((slot) => ({ slot, outcome: "hit" as const }))), true);
  check("La quarta non si guadagna con due su tre", hasFourth([{ slot: 1, outcome: "hit" }, { slot: 2, outcome: "hit" }, { slot: 3, outcome: "miss" }, { slot: 4, outcome: "hit" }]), false);
  check("Rinviata: scelta persa", pickOutcome(1, "none", null), "miss");
  check("Senza dati: in attesa", pickOutcome(1, "pending", null), "pending");
  check("Non risulta in campo: persa", pickOutcome(1, "played", { ...none, found: false }), "miss");
  check("Un solo vivo vince", winnersAfter(3, ["a"], ["b"]), ["a"]);
  check("Cadono insieme: dividono", winnersAfter(3, [], ["a", "b"]), ["a", "b"]);
  check("Da solo in prova si va avanti", winnersAfter(1, ["a"], []), null);
  const pool = new Map([["d", { role: "DEF" as Role, playing: true }], ["m", { role: "MID" as Role, playing: true }], ["f", { role: "FWD" as Role, playing: true }]]);
  const three = [{ slot: 1, playerId: "d" }, { slot: 2, playerId: "m" }, { slot: 3, playerId: "f" }];
  check("Scelta completa accettata", choiceProblem(three, false, pool, new Set()), null);
  check("Scelta già usata rifiutata", Boolean(choiceProblem(three, false, pool, new Set(["m"]))), true);
  check("Con la quarta ne servono quattro", Boolean(choiceProblem(three, true, pool, new Set())), true);

  // ---------- PitchAPI ----------
  const squad = [{ name: "Lautaro Martínez" }, { name: "Josep Martínez" }, { name: "Romano Floriani" }, { name: "Hakan Çalhanoğlu" }];
  check("Cognome e iniziale", matchPlayer("Martinez L.", squad)?.name, "Lautaro Martínez");
  check("Cognome ambiguo: nessuno", matchPlayer("Martinez", squad), null);
  check("Soprannome", matchPlayer("Floriani Mussolini", squad)?.name, "Romano Floriani");
  check("Lettere speciali", matchPlayer("Calhanoglu", squad)?.name, "Hakan Çalhanoğlu");
  const shots = [
    { player: { id: "p" }, event_type: "Goal", is_on_target: true },
    { player: { id: "p" }, event_type: "AttemptSaved", is_on_target: true, is_blocked: true },
    { player: { id: "p" }, event_type: "Goal", is_on_target: true, is_own_goal: true },
  ];
  check("I murati e gli autogol non contano", playerNumbers("p", shots, [{ event_type: "yellowcard", player: { id: "p" } }]), { goals: 1, cards: 1, shots: 1 });
  check("Dati incompleti: si aspetta", [matchReady(shots, 1, 1), matchReady(shots, 3, 0), matchReady([], 0, 0)], [true, false, false]);
  check("Stagione nel formato della fonte", apiSeason("2026-27"), "2026/2027");

  // ---------- Torneo intero ----------
  const fake = new FakeSupabase(tables());
  const saved = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY];
  process.env.NEXT_PUBLIC_SUPABASE_URL = await fake.start();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "finta";
  try {
    const service = await import("../lib/server/player-survivor/service");
    const refused = async (name: string, run: () => Promise<unknown>) => {
      try {
        await run();
        check(name, "accettato", "rifiutato");
      } catch (error) {
        check(name, Boolean((error as { status?: number }).status) || (error as Error).message, true);
      }
    };
    const id = (await service.runAdminAction({ action: "create", name: "Vero", startMatchday: 1, isTest: false })).id!;
    check("In bozza i giocatori non lo vedono", (await service.playerScreen("anna", false, null)).view, null);
    await service.runAdminAction({ action: "open", id });
    await service.enter("anna", false, id);
    await service.enter("bruno", false, id);
    const choices = (n: number) => [{ slot: 1, playerId: `DEF${n}` }, { slot: 2, playerId: `MID${n}` }, { slot: 3, playerId: `FWD${n}` }];
    await service.savePicks("anna", false, id, choices(1));
    await service.savePicks("bruno", false, id, choices(2));
    check("A scelte aperte non si vedono quelle degli altri", (await service.playerScreen("anna", false, id)).view?.board, null);
    await refused("Non si calcola prima della chiusura", () => service.runAdminAction({ action: "settle", id }));
    await service.runAdminAction({ action: "lock", id });
    await refused("A scelte chiuse non si cambia", () => service.savePicks("anna", false, id, choices(3)));
    await refused("Senza dati non si calcola", () => service.runAdminAction({ action: "settle", id }));
    // Anna: tre su tre. Bruno: uno su tre.
    for (const playerId of ["DEF1", "MID1", "FWD1", "DEF2", "MID2", "FWD2"]) {
      const good = playerId.endsWith("1") || playerId === "DEF2";
      await service.runAdminAction({ action: "correct", id, playerId, goals: 0, cards: 0, shots: good ? 2 : 0 });
    }
    await service.runAdminAction({ action: "settle", id });
    let anna = (await service.playerScreen("anna", false, id)).view!;
    check("Si passa al turno 2", [anna.turn?.number, anna.alive], [2, 2]);
    check("Anna ha la quarta, Bruno no", [anna.me?.fourth, (await service.playerScreen("bruno", false, id)).view?.me?.fourth], [true, false]);
    check("I calciatori usati spariscono", anna.pool.some((player) => player.id === "DEF1"), false);
    await refused("Un calciatore usato non si risceglie", () => service.savePicks("bruno", false, id, choices(2)));
    await service.savePicks("anna", false, id, [...choices(3), { slot: 4, playerId: "MID4" }]);
    await service.runAdminAction({ action: "lock", id });
    for (const playerId of ["DEF3", "MID3", "FWD3", "MID4"]) {
      await service.runAdminAction({ action: "correct", id, playerId, goals: playerId === "MID4" ? 1 : 0, cards: 0, shots: 0 });
    }
    await service.runAdminAction({ action: "settle", id });
    anna = (await service.playerScreen("anna", false, id)).view!;
    check("La quarta salva Anna; chi non sceglie è fuori; vince Anna", [anna.status, anna.winners, anna.alive], ["finished", ["anna"], 1]);

    // ---------- Lettura automatica, con una fonte finta ----------
    const { readTurn } = await import("../lib/server/player-survivor/read");
    const { loadState } = await import("../lib/server/player-survivor/store");
    const test = (await service.runAdminAction({ action: "create", name: "Prova", startMatchday: 1, isTest: true })).id!;
    await service.runAdminAction({ action: "open", id: test });
    await refused("La prova la vede solo il super admin", () => service.enter("anna", false, test));
    await service.enter("anna", true, test);
    await service.savePicks("anna", true, test, choices(1));
    await service.runAdminAction({ action: "lock", id: test });
    let status = "scheduled";
    const source = (async (path: string) => {
      if (path === "/v1/leagues") return { leagues: [{ id: "l1", name: "Serie A", country_code: "ITA" }] };
      if (path.startsWith("/v1/leagues/")) return { matches: [{ id: "x", status, home_team: { id: "th", name: "uno" }, away_team: { id: "ta", name: "due" }, score_home: 1, score_away: 0 }] };
      if (path.endsWith("/shots")) return { periods: [{ shots: [{ player: { id: "pa" }, event_type: "Goal", is_on_target: true }] }] };
      if (path.endsWith("/events")) return { events: [{ event_type: "yellowcard", player: { id: "pm" } }] };
      return [
        { player: { id: "pa", name: "DEF1" }, team_id: "th" },
        { player: { id: "pm", name: "MID1" }, team_id: "th" },
      ];
    }) as never;
    let state = await loadState(test);
    check("Partita non finita: si aspetta", await readTurn(state, state.turns[0], false, source), { read: 0, waiting: 3 });
    status = "finished";
    check("A partita finita si leggono tutti", await readTurn(state, state.turns[0], false, source), { read: 3, waiting: 0 });
    state = await loadState(test);
    const read = (id: string) => state.results.filter((row) => row.turn_id === state.turns[0].id && row.player_id === id).map((row) => [row.found, row.goals, row.cards, row.shots])[0];
    check("Gol e tiro, cartellino, non trovato", [read("DEF1"), read("MID1"), read("FWD1")], [[true, 1, 0, 1], [true, 0, 1, 0], [false, 0, 0, 0]]);
    await refused("Con un nome non trovato serve la conferma", () => service.runAdminAction({ action: "settle", id: test }));
    await service.runAdminAction({ action: "settle", id: test, force: true });
    check("In prova da soli si va avanti", (await service.playerScreen("anna", true, test)).view?.turn?.number, 2);
  } finally {
    await fake.stop();
    [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY] = saved;
    if (saved[0] === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (saved[1] === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
  return cases;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runPlayerSurvivorChecks().then((cases) => {
    const failed = cases.filter((item) => !item.pass);
    console.log(`Player Survivor: ${failed.length ? "FAILED" : "PASSED"} ${cases.length - failed.length}/${cases.length}`);
    for (const item of failed) console.log(`- ${item.name}: ${item.detail}`);
    process.exit(failed.length ? 1 : 0);
  });
}
