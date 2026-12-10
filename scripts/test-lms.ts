// Last Man Standing: la lettura della Premier e una partita intera su un finto database.
// Non tocca il database vero e non contatta Sky.
import { PREMIER_CLUBS, PREMIER_COMPETITION_ID } from "../lib/premier/clubs";
import { parsePremier, type PremierFixture } from "../lib/premier/matches";
import { SHIELD_PATTERNS, SHIELD_SYMBOLS } from "../lib/survivor/shields";
import { clubByName } from "../lib/club-colors";
import { FakeSupabase, type Tables } from "./fake-supabase";

const SEASON = "season-1";
const NOW = Date.UTC(2026, 11, 10);
const DAY = 86_400_000;
const MATCHDAYS = [17, 18, 19];

const clubId = (index: number) => `pl-${index + 1}`;

/** In casa sempre le prime dieci, le ospiti ruotano: ogni giornata ha coppie nuove. */
function fixtures(): PremierFixture[] {
  return MATCHDAYS.flatMap((matchday, week) => Array.from({ length: 10 }, (_, index) => ({
    matchday,
    home: PREMIER_CLUBS[index].code,
    away: PREMIER_CLUBS[10 + ((index + week) % 10)].code,
    kickoffAt: NOW + (week + 1) * 7 * DAY + index * 3_600_000,
    finished: false,
    goals: null,
    held: false,
  })));
}

function tables(): Tables {
  return {
    clubs: PREMIER_CLUBS.map((club, index) => ({ id: clubId(index), code: club.code, competition_id: PREMIER_COMPETITION_ID })),
    club_translations: PREMIER_CLUBS.map((club, index) => ({ club_id: clubId(index), locale: "it", name: club.name, short_name: club.short })),
    profiles: ["anna", "bruno"].map((name) => ({ id: name, display_name: name, email: `${name}@prova.test` })),
    platform_settings: [],
    premier_matches: [],
    survivor_tournaments: [],
    survivor_turns: [],
    survivor_players: [],
    survivor_test_matches: [],
    survivor_invites: [],
    survivor_paths: [],
    survivor_rebuys: [],
    survivor_picks: [],
    survivor_events: [],
  };
}

/** La pagina di Sky ridotta all'osso. */
function page(matches: { status: string; date: string; home: [string, number]; away: [string, number] }[]) {
  const list = matches.map((match) => ({ status: match.status, date: match.date, home: { name: match.home[0], goal: match.home[1] }, away: { name: match.away[0], goal: match.away[1] } }));
  const data = { competitionMatchList: [{ round: 5, matchDayList: [{ matchList: list }] }] };
  return `<script type="application/json" data-props="true">${JSON.stringify(data)}</script>`;
}

import { DEFAULT_PAYPAL_URL } from "../lib/games";

async function main() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, got: unknown, want: unknown) => {
    total += 1;
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}: ${JSON.stringify(got)}`);
  };

  // ---------- La pagina di Sky ----------
  const read = parsePremier(page([
    { status: "FullTime", date: "2026-09-19T11:30:00.000Z", home: ["Arsenal", 2], away: ["Man. City", 1] },
    { status: "PreMatch", date: "2026-09-19T14:00:00.000Z", home: ["Chelsea", 0], away: ["Leeds", 0] },
    { status: "Postponed", date: "2026-09-19T14:00:00.000Z", home: ["Fulham", 0], away: ["Everton", 0] },
    { status: "PreMatch", date: "2026-10-28T19:00:00.000Z", home: ["Liverpool", 0], away: ["Sunderland", 0] },
  ]));
  check("Partita finita: risultato e squadre", [read[0].home, read[0].away, read[0].finished, read[0].goals], ["arsenal", "man. city", true, [2, 1]]);
  check("Partita da giocare: nessun risultato", [read[1].finished, read[1].goals, read[1].held], [false, null, false]);
  check("Rinviata, e spostata di settimane: non si scelgono", [read[2].held, read[3].held], [true, true]);
  let unknown = "";
  try {
    parsePremier(page([{ status: "PreMatch", date: "2026-09-19T14:00:00.000Z", home: ["Squadra Nuova", 0], away: ["Leeds", 0] }]));
  } catch (error) {
    unknown = (error as Error).message;
  }
  check("Una squadra sconosciuta ferma la lettura", unknown, "Squadra di Premier sconosciuta: squadra nuova.");
  check("Una pagina diversa non dà partite", parsePremier("<html></html>"), []);

  // ---------- Stemmi ----------
  check("Ogni squadra ha scudetto, simbolo e colori", PREMIER_CLUBS.filter((club) => !SHIELD_PATTERNS[club.code] || !SHIELD_SYMBOLS[club.code] || clubByName(club.name)?.code !== club.code || clubByName(club.short)?.code !== club.code).map((club) => club.code), []);

  // ---------- Una partita intera ----------
  const fake = new FakeSupabase(tables());
  process.env.NEXT_PUBLIC_SUPABASE_URL = await fake.start();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "finta";
  const { savePremier, editPremierMatch } = await import("../lib/server/premier");
  const service = await import("../lib/server/survivor/service");
  const { loadSnapshot, listTournamentRows } = await import("../lib/server/survivor/store");
  const { adminList } = await import("../lib/server/survivor/admin");

  check("La prima lettura scrive tutte le partite", await savePremier(fixtures(), NOW), 30);
  check("La seconda non riscrive niente", await savePremier(fixtures(), NOW), 0);
  check("Il pannello offre le giornate ancora da giocare", (await adminList("premier", NOW)).matchdays, MATCHDAYS);

  const real = await service.createTournament("admin", { name: "Premier", isTest: false, seasonId: SEASON, startMatchday: 17, competition: "premier" }, NOW);
  await service.openTournament("admin", real, NOW);
  let snap = await loadSnapshot(real);
  check("Turni sulle giornate di Premier", snap.turns.map((turn) => [turn.number, turn.matchday, turn.matches.length]), [[1, 17, 10], [2, 18, 10], [3, 19, 10]]);
  check("Si chiude alla prima partita", snap.turns[0].deadlineAt, NOW + 7 * DAY);
  check("Le 20 squadre di Premier", snap.clubs.length, 20);

  const screen = await service.playerScreen("anna", null, NOW, "premier");
  check("La schermata è di Last Man Standing", [screen.competition, screen.view?.tournament.competition], ["premier", "premier"]);
  check("FantaSurvivor non vede il torneo di Premier", (await service.playerScreen("anna", null, NOW)).view, null);
  check("Gli elenchi dei due giochi sono separati", [(await listTournamentRows("serie-a")).length, (await listTournamentRows("premier")).length], [0, 1]);

  await service.enterTournament("anna", real, NOW);
  const code = (await service.playerScreen("anna", real, NOW)).view?.inviteCode ?? "";
  await service.enterTournament("bruno", real, NOW, code);
  snap = await loadSnapshot(real);
  const pathOf = (user: string, slot = 1) => snap.paths.find((path) => path.slot === slot && path.playerId === snap.players.find((player) => player.userId === user)?.id)?.id ?? "";
  await service.claimPayment("anna", real, pathOf("anna"), NOW);
  await service.claimPayment("bruno", real, pathOf("bruno"), NOW);
  snap = await loadSnapshot(real);
  check("Il referral regala il percorso anche qui", Boolean(pathOf("anna", 4)), true);

  await service.savePick("anna", real, pathOf("anna"), clubId(0), NOW);
  await service.savePick("anna", real, pathOf("anna", 4), clubId(2), NOW);
  await service.savePick("bruno", real, pathOf("bruno"), clubId(10), NOW);

  // Vincono le squadre di casa; una partita resta senza risultato.
  const lock = NOW + 7 * DAY;
  const results = fixtures().map((fixture) => fixture.matchday === 17 && fixture.home !== PREMIER_CLUBS[4].code
    ? { ...fixture, finished: true, goals: [1, 0] as [number, number] }
    : fixture);
  await savePremier(results, lock);
  await service.advance(real, lock + DAY);
  snap = await loadSnapshot(real);
  check("Passa chi vince, esce chi perde", snap.paths.map((path) => [path.id === pathOf("bruno"), path.status]).filter(([, status]) => status === "out"), [[true, "out"]]);
  check("Il turno è calcolato", [snap.turns[0].settledAt !== null, snap.turns[1].settledAt], [true, null]);

  // L'admin corregge una partita e la lettura successiva non la cambia.
  const second = snap.turns[1].matches[0];
  await editPremierMatch(second.id, { goals: [0, 3] });
  await editPremierMatch(snap.turns[1].matches[1].id, { held: true });
  await savePremier(results, lock + 2 * DAY);
  snap = await loadSnapshot(real);
  const find = (id: string) => snap.turns[1].matches.find((match) => match.id === id)!;
  check("Il risultato dell'admin resta", [find(second.id).homeGoals, find(second.id).awayGoals, find(second.id).finished], [0, 3, true]);
  check("Anche il rinvio dell'admin", snap.turns[1].matches.filter((match) => match.held).length, 1);
  await editPremierMatch(second.id, { auto: true });
  await savePremier(results, lock + 3 * DAY);
  snap = await loadSnapshot(real);
  check("«Torna automatico» ridà la parola a Sky", [find(second.id).finished, find(second.id).homeGoals], [false, null]);

  // Torneo di prova: partite finte tra squadre di Premier.
  const trial = await service.createTournament("admin", { name: "Prova", isTest: true, seasonId: SEASON, startMatchday: null, competition: "premier" }, NOW);
  await service.addFakePlayers(trial, 6, NOW);
  await service.randomPicks(trial, false, NOW);
  await service.closeTestTurn(trial, NOW);
  await service.randomResults(trial);
  await service.advance(trial, NOW);
  const test = await loadSnapshot(trial);
  check("Il torneo di prova va avanti con squadre di Premier", [test.turns[0].matches.length, test.turns[0].settledAt !== null, test.clubs.every((club) => clubByName(club.name))], [10, true, true]);

  // Stemmi caricati: dal nome del file al club, e nelle pagine solo l'indirizzo.
  const { clubOfFile } = await import("../lib/club-logo-files");
  const { lightBadges, decodeLogo } = await import("../lib/server/club-logo");
  check("Il file dice il club", ["Liverpool.png", "manchester-united-logo.svg", "MCI.png", "inter_milan.png", "AC Milan.png", "Hellas Verona.webp", "stemma.png"].map(clubOfFile),
    ["liverpool", "man. united", "man. city", "inter", "milan", "verona", null]);
  const stored = `data:image/png;base64,${Buffer.from("finto").toString("base64")}`;
  const light = lightBadges([{ code: "man. city", primary: "#000000", secondary: "#000000", logoUrl: stored }, { code: "inter", primary: "#000000", secondary: "#000000", logoUrl: "https://esempio.test/inter.png" }]);
  check("Nelle pagine va l'indirizzo, non l'immagine", [/^\/api\/club-logo\/man\.%20city\?v=[0-9a-f]{10}$/.test(light[0].logoUrl ?? ""), light[1].logoUrl], [true, "https://esempio.test/inter.png"]);
  check("L'immagine si ricostruisce", [decodeLogo(stored)?.type, Buffer.from(decodeLogo(stored)!.bytes).toString()], ["image/png", "finto"]);

  // Ogni gioco ha il suo conto.
  const { readGamePay, setGamePay } = await import("../lib/server/platform-settings");
  await setGamePay("admin", "serie-a", { paypalUrl: "https://paypal.me/survivor", bank: "Conto Survivor" });
  check("Il conto di FantaSurvivor non vale per Last Man Standing", await readGamePay("premier"), { paypalUrl: DEFAULT_PAYPAL_URL, bank: "" });
  await setGamePay("admin", "premier", { paypalUrl: "https://paypal.me/lms" });
  check("I due conti restano separati", [(await readGamePay("serie-a")).paypalUrl, (await readGamePay("premier")).paypalUrl, (await readGamePay("serie-a")).bank], ["https://paypal.me/survivor", "https://paypal.me/lms", "Conto Survivor"]);
  check("La schermata di Last Man Standing mostra il suo", (await service.playerScreen("anna", real, NOW, "premier")).pay?.paypalUrl, "https://paypal.me/lms");

  await fake.stop();
  for (const failure of failures) console.log(`- ${failure}`);
  console.log(`Last Man Standing: ${failures.length === 0 ? "PASSED" : "FAILED"} ${total - failures.length}/${total}`);
  process.exit(failures.length > 0 ? 1 : 0);
}

main().catch((error: unknown) => {
  console.log(`- ${error instanceof Error ? error.stack : String(error)}`);
  console.log("Last Man Standing: FAILED 0/1");
  process.exit(1);
});
