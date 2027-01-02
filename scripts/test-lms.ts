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
    // Finché il gioco è «Coming soon» ci entrano solo i super admin: Carlo è un utente normale.
    profiles: ["anna", "bruno", "carlo"].map((name) => ({ id: name, display_name: name, email: `${name}@prova.test`, platform_role: name === "carlo" ? "member" : "super_admin" })),
    seasons: [{ id: SEASON, code: "2026-27", status: "running", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    season_clubs: [],
    gameweeks: [],
    real_matches: [],
    vote_imports: [],
    admin_audit_logs: [],
    pronostici: [],
    pronostico_risposte: [],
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
  check("Survivor non vede il torneo di Premier", (await service.playerScreen("anna", null, NOW)).view, null);
  check("Gli elenchi dei due giochi sono separati", [(await listTournamentRows("serie-a")).length, (await listTournamentRows("premier")).length], [0, 1]);

  check("«Coming soon»: un giocatore non entra", await service.enterTournament("carlo", real, NOW).then(() => "entrato", (error: Error) => error.message), "Last Man Standing non è ancora aperto.");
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
  const { lightBadges, lightAnnouncements, decodeLogo, imageResponse } = await import("../lib/server/club-logo");
  check("Il file dice il club", ["Liverpool.png", "manchester-united-logo.svg", "MCI.png", "inter_milan.png", "AC Milan.png", "Hellas Verona.webp", "stemma.png"].map(clubOfFile),
    ["liverpool", "man. united", "man. city", "inter", "milan", "verona", null]);
  const stored = `data:image/png;base64,${Buffer.from("finto").toString("base64")}`;
  const light = lightBadges([{ code: "man. city", primary: "#000000", secondary: "#000000", logoUrl: stored }, { code: "inter", primary: "#000000", secondary: "#000000", logoUrl: "https://esempio.test/inter.png" }]);
  check("Nelle pagine va l'indirizzo, non l'immagine", [/^\/api\/club-logo\/man\.%20city\?v=[0-9a-f]{10}$/.test(light[0].logoUrl ?? ""), light[1].logoUrl], [true, "https://esempio.test/inter.png"]);
  check("L'immagine si ricostruisce", [decodeLogo(stored)?.type, Buffer.from(decodeLogo(stored)!.bytes).toString()], ["image/png", "finto"]);
  const version = light[0].logoUrl!.split("?v=")[1];
  const kept = (value: string | null, v: string | null) => {
    const response = imageResponse(value, v);
    return [response.status, response.headers.get("cache-control"), response.headers.get("vercel-cdn-cache-control")];
  };
  check("L'immagine si tiene a lungo solo con l'indirizzo giusto", [kept(stored, version), kept(stored, "vecchio"), kept(null, version)],
    [[200, "public, max-age=31536000, immutable", "public, max-age=31536000"], [200, "public, max-age=300", null], [404, null, null]]);
  const poster = lightAnnouncements([{ id: "annuncio-1", kind: "image", title: null, body: null, imageUrl: stored, ctaLabel: null, ctaHref: null, isActive: true, oncePerUser: true }]);
  check("Anche le locandine restano fuori dalle pagine", poster[0].imageUrl, `/api/announcement-image/annuncio-1?v=${version}`);

  // Quaranta stemmi da 20 KB: in memoria (letta a ogni pagina) devono stare in un blocco da 8 KB, l'admin li riceve interi.
  const { ADMIN_BADGES } = await import("../lib/club-colors");
  const { loadClubBadgeOverrides, readClubLogo, readFullClubBadges } = await import("../lib/server/club-badges");
  const heavy = `data:image/png;base64,${Buffer.alloc(15_000, 7).toString("base64")}`;
  fake.tables.club_badges = ADMIN_BADGES.map((club) => ({ club_code: club.code, primary_color: "#000000", secondary_color: "#ffffff", logo_url: heavy }));
  const common = await loadClubBadgeOverrides();
  check("Gli stemmi in memoria condivisa sono leggeri", [common.length === ADMIN_BADGES.length, JSON.stringify(common).length < 8192], [true, true]);
  check("L'admin riceve le immagini intere", (await readFullClubBadges()).every((badge) => badge.logoUrl === heavy), true);
  check("Lo stemma si legge uno alla volta", [await readClubLogo(ADMIN_BADGES[0].code) === heavy, await readClubLogo("inventato")], [true, null]);

  // Ogni gioco ha il suo conto.
  const { readGamePay, setGamePay } = await import("../lib/server/platform-settings");
  await setGamePay("admin", "serie-a", { paypalUrl: "https://paypal.me/survivor", bank: "Conto Survivor" });
  check("Il conto di Survivor non vale per Last Man Standing", await readGamePay("premier"), { paypalUrl: DEFAULT_PAYPAL_URL, bank: "" });
  await setGamePay("admin", "premier", { paypalUrl: "https://paypal.me/lms" });
  check("I due conti restano separati", [(await readGamePay("serie-a")).paypalUrl, (await readGamePay("premier")).paypalUrl, (await readGamePay("serie-a")).bank], ["https://paypal.me/survivor", "https://paypal.me/lms", "Conto Survivor"]);
  check("La schermata di Last Man Standing mostra il suo", (await service.playerScreen("anna", real, NOW, "premier")).pay?.paypalUrl, "https://paypal.me/lms");

  // ---------- Una partita di Premier nel gioco bonus di Survivor ----------
  const bonus = await import("../lib/server/pronostico");
  const LATER = lock + 4 * DAY;
  check("Senza gioco bonus la Premier non serve", await bonus.bonusWaitsForPremier(), false);
  const offered = (await bonus.adminPronostici(LATER)).matches["serie-a"];
  check("Survivor propone anche le partite di Premier", [offered.length > 0, offered[0]?.league], [true, "Premier"]);
  await bonus.runPronosticoAction("admin", { action: "create", competition: "serie-a", matchId: offered[0].id, market: "1x2", restart: true }, LATER);
  // Al bonus di Survivor gioca chi lì ha premuto «Ho pagato», anche da eliminato: Carlo e Anna sì, Bruno no.
  fake.tables.survivor_tournaments.push({ id: "survivor-a", season_id: SEASON, competition: "serie-a", name: "Survivor", status: "finished", is_test: false, created_at: new Date(NOW).toISOString() });
  for (const [name, status, claimed] of [["carlo", "alive", true], ["anna", "out", true], ["bruno", "alive", false]] as const) {
    fake.tables.survivor_players.push({ id: `sv-${name}`, tournament_id: "survivor-a", user_id: name });
    fake.tables.survivor_paths.push({ id: `sv-path-${name}`, player_id: `sv-${name}`, slot: 1, status, claimed_at: claimed ? new Date(NOW).toISOString() : null, excluded_at: null });
  }
  const card = await bonus.pronosticoFor("carlo", "serie-a", LATER);
  check("Si vede in Survivor, si può rispondere", [card?.home, card?.open, card?.closesAt], [offered[0].home, true, offered[0].kickoffAt]);
  check("In Last Man Standing no", await bonus.pronosticoFor("carlo", "premier", LATER), null);
  await bonus.saveAnswer("carlo", card!.id, "1", LATER);
  await bonus.saveAnswer("anna", card!.id, "X", LATER);
  const refused = (name: string, id: string) => bonus.saveAnswer(name, id, "1", LATER).then(() => "salvato", (error: Error) => error.message);
  const unpaid = await bonus.pronosticoFor("bruno", "serie-a", LATER);
  check("Chi non ha premuto «Ho pagato» vede il bonus ma non gioca", [unpaid?.home, unpaid?.member, await refused("bruno", card!.id)], [offered[0].home, false, "Il gioco bonus è per chi partecipa a Survivor: iscriviti e premi «Ho pagato»."]);
  // Una risposta data prima della regola resta salvata, ma non si conta.
  fake.tables.pronostico_risposte.push({ pronostico_id: card!.id, user_id: "bruno", choice: "2", saved_at: new Date(LATER).toISOString() });
  const desk = await bonus.adminPronostici(LATER);
  check("I conteggi sono solo di chi può giocare", [desk.status["serie-a"]?.players, desk.items.find((one) => one.id === card!.id)?.answers, (await bonus.pronosticoFor("carlo", "serie-a", LATER))?.players], [2, { "1": 1, X: 1 }, 2]);
  check("La sveglia sa che aspetta un risultato di Premier", await bonus.bonusWaitsForPremier(), true);
  await editPremierMatch(offered[0].id, { goals: [2, 0] });
  const after = offered[0].kickoffAt + DAY;
  check("Il risultato arriva: chi ha indovinato resta, gli altri escono", [Boolean((await bonus.pronosticoFor("carlo", "serie-a", after))?.eliminated), Boolean((await bonus.pronosticoFor("anna", "serie-a", after))?.eliminated)], [false, true]);
  check("A risultato arrivato non aspetta più", await bonus.bonusWaitsForPremier(), false);

  // Con un torneo aperto il bonus chiude insieme alla scelta della squadra, anche se la partita è dopo.
  const closing = (await loadSnapshot(real)).turns[1].deadlineAt;
  const later = (await bonus.adminPronostici(LATER)).matches.premier.find((item) => item.kickoffAt > closing)!;
  await bonus.runPronosticoAction("admin", { action: "create", competition: "premier", matchId: later.id, market: "1x2" }, LATER);
  for (const row of fake.tables.pronostici) if (row.competition === "premier") row.created_at = new Date(LATER).toISOString();
  check("Chi gioca solo in Survivor non gioca al bonus di Last Man Standing", await refused("carlo", fake.tables.pronostici.find((row) => row.competition === "premier")!.id as string), "Il gioco bonus è per chi partecipa a Last Man Standing: iscriviti e premi «Ho pagato».");
  const tied = await bonus.pronosticoFor("anna", "premier", closing - 1);
  check("Il bonus chiude con la scelta della squadra", [tied?.closesAt, tied?.open], [closing, true]);
  check("Dopo la scadenza non si risponde", await bonus.saveAnswer("anna", tied!.id, "1", closing).then(() => "salvato", (error: Error) => error.message), "Il gioco bonus è già iniziato: entri dal prossimo.");

  // ---------- Archivio ----------
  await service.archiveTournament("admin", real, true);
  check("Archiviare chiude il torneo, senza vincitori", [(await loadSnapshot(real)).tournament.status, (await loadSnapshot(real)).tournament.result], ["finished", null]);
  const gone = await service.playerScreen("anna", real, NOW, "premier");
  check("I giocatori non lo vedono più, nemmeno col link", [gone.tournaments.some((item) => item.id === real), gone.view?.tournament.id === real], [false, false]);
  check("Nemmeno il tabellone", await service.playerBoard("anna", real, null, NOW).then(() => "aperto", (error: Error) => error.message), "Torneo non trovato.");
  check("L'admin lo trova in archivio", (await adminList("premier", NOW)).tournaments.filter((item) => item.archived).map((item) => item.id), [real]);
  await service.archiveTournament("admin", real, false);
  check("Tolto dall'archivio si rivede", (await service.playerScreen("anna", real, NOW, "premier")).view?.tournament.id, real);
  const draft = await service.createTournament("admin", { name: "Bozza", isTest: false, seasonId: SEASON, startMatchday: 18, competition: "premier" }, NOW);
  check("Una bozza non si archivia", await service.archiveTournament("admin", draft, true).then(() => "sì", () => "no"), "no");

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
