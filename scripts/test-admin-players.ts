// Area superadmin, «Calciatori»: elenco, ricerca, file degli indisponibili e letture della pagina.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Tables } from "./fake-supabase";
import { filterPlayers, outList, parseAvailabilityFile, playerTab, type CurrentMark, type ListPlayer } from "../lib/admin-players";

const SEASON = "season-open";
const HOUR = 60 * 60 * 1000;
const from = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
/** Più registrazioni di quante ne dia una sola richiesta. */
const MANY = 1100;

function seed(): Tables {
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: {} }],
    seasons: [{ id: SEASON, code: "2026-27", status: "running", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    competitions: [{ id: "competition-1", code: "serie_a" }],
    competition_translations: [{ competition_id: "competition-1", locale: "it", name: "Serie A" }],
    gameweeks: [
      { id: "gw-1", season_id: SEASON, number: 1, status: "final", deadline_at: from(-200) },
      { id: "gw-2", season_id: SEASON, number: 2, status: "open", deadline_at: from(30) },
    ],
    private_leagues: [{ id: "league-bar", owner_user_id: "user-boss", season_id: SEASON }],
    players: [],
    player_registrations: [],
    app_settings: [],
    system_settings: [{ id: 1, availability_provider: "api-sports", api_sports_league_id: 135, api_sports_season: 2026 }],
    player_availability: [
      { player_id: "p-0001", matchday: 2, status: "injured", play_probability: null, reason: "ginocchio", source_provider: "fantacalcio" },
      { player_id: "p-0002", matchday: 1, status: "suspended", play_probability: null, reason: null, source_provider: "fantacalcio" },
      { player_id: "p-0003", matchday: 2, status: "available", play_probability: 90, reason: null, source_provider: "manual" },
    ],
  };
  for (let index = 1; index <= MANY; index += 1) {
    const key = String(index).padStart(4, "0");
    tables.players.push({ id: `p-${key}`, full_name: `Calciatore ${key}` });
    tables.player_registrations.push({
      id: `reg-${key}`, player_id: `p-${key}`, season_id: SEASON, role: "MID", role_locked: false, club_id: "club-x",
      effective_from_gameweek: 1, effective_to_gameweek: index === MANY ? 1 : null,
    });
  }
  Object.assign(tables, { clubs: [{ id: "club-x", code: "XXX" }], club_translations: [{ club_id: "club-x", locale: "it", name: "Ics", short_name: "XXX" }], season_clubs: [{ season_id: SEASON, club_id: "club-x" }] });
  return tables;
}

export async function runAdminPlayerChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  // --- Regole, senza database
  const player = (name: string, over: Partial<ListPlayer> = {}): ListPlayer => ({
    id: name, playerId: name, name, roleLabel: "C", roleLocked: false, club: "Milan", status: "active", ...over,
  });
  const players = [player("Leão", { roleLabel: "A" }), player("Barella", { club: "Inter", roleLocked: true }), player("Vecchio", { status: "released" })];
  const names = (filter: Parameters<typeof filterPlayers>[1]) => filterPlayers(players, filter).map((item) => item.name).join();
  const base = { query: "", role: "" as const, club: "", status: "active" as const };
  check("Elenco: di partenza solo gli attivi", names(base) === "Leão,Barella", names(base));
  check("Elenco: ruolo, squadra, ceduti e ruoli corretti", [
    names({ ...base, role: "A" }), names({ ...base, club: "Inter" }), names({ ...base, status: "released" }), names({ ...base, status: "locked" }),
  ].join("|") === "Leão|Barella|Vecchio|Barella");
  check("Ricerca: senza accenti, per squadra, e trova anche i ceduti", names({ ...base, query: "leao" }) === "Leão" && names({ ...base, query: "inter" }) === "Barella" && names({ ...base, query: "vecc" }) === "Vecchio");
  const mark = (playerId: string, status: CurrentMark["status"], manual = false): CurrentMark => ({ playerId, status, probability: null, reason: null, manual });
  const out = outList([mark("d", "starter"), mark("c", "doubt"), mark("b", "injured"), mark("a", "suspended"), mark("e", "available", true)], (id) => id).map((item) => item.playerId).join();
  check("Indisponibili: prima gli assenti, poi i dubbi e quelli messi a mano; i titolari no", out === "a,b,c,e", out);
  const csv = parseAvailabilityFile("x.csv", "nome,squadra,stato\nRossi,Inter,injured,50,botta\n,,\nVerdi,Milan,doubt");
  check("File CSV: salta i titoli e le righe vuote", csv.length === 2 && csv[0].playProbability === 50 && csv[0].reason === "botta" && csv[1].playProbability === null, JSON.stringify(csv));
  let broken = "";
  try {
    parseAvailabilityFile("x.json", "{rotto");
  } catch (error) {
    broken = (error as Error).message;
  }
  check("File JSON rotto: messaggio semplice", broken === "Il file JSON non si legge.", broken);
  check("Schede: quella sconosciuta porta a «Elenco»", playerTab("importa") === "importa" && playerTab("boh") === "elenco");

  // --- Con il finto database
  const fake = new FakeSupabase(seed(), { indexed: true });
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "ALLOW_REAL_EXTERNAL_CALLS", "VERCEL", "VERCEL_ENV"]) delete process.env[name];

  try {
    const { loadListone } = await import("../lib/server/listone-view");
    const { loadAvailabilityBoard } = await import("../lib/server/availability");
    const listone = await loadListone("user-boss", "serie_a", "2026-27");
    check("Listone: tutti i calciatori, anche oltre mille", listone.players.length === MANY && listone.summary.active === MANY - 1, `${listone.players.length} ${listone.summary.active}`);
    check("Listone: ogni riga ha il codice del calciatore", listone.players[0].playerId === "p-0001" && listone.players[0].id === "reg-0001");
    const board = await loadAvailabilityBoard();
    check(
      "Indisponibili: solo la giornata aperta, con chi è stato messo a mano",
      board.matchday === 2 && board.marks.map((item) => `${item.playerId}:${item.status}:${item.manual}`).join() === "p-0001:injured:false,p-0003:available:true",
      JSON.stringify([board.matchday, board.marks]),
    );
    check("Aprire la pagina non scrive niente", fake.writes().length === 0, String(fake.writes().length));

    const { readAvailabilitySettings, saveAvailabilitySettings } = await import("../lib/server/availability");
    await saveAvailabilitySettings({ provider: "api-football", leagueId: 99, season: 2027 });
    const kept = (await readAvailabilitySettings()).settings;
    check("Fonte: codice del campionato e anno restano salvati", kept.leagueId === 99 && kept.season === 2027, `${kept.leagueId} ${kept.season}`);
  } catch (error) {
    check("Prova completata", false, error instanceof Error ? error.message : String(error));
  } finally {
    await fake.stop();
  }

  return { passed: total - failures.length, total, failures };
}

runAdminPlayerChecks().then((result) => {
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
});
