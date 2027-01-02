// Survivor dall'inizio alla fine su un finto database: iscrizioni, referral, scelte,
// turni, rientri e vincitore. Non tocca il database vero.
import { FakeSupabase, type Tables } from "./fake-supabase";
import { runVenueChecks } from "./venue-checks";

const SEASON = "season-1";
const NOW = Date.UTC(2026, 11, 10);
const DAY = 86_400_000;

function tables(): Tables {
  const clubs = Array.from({ length: 20 }, (_, index) => ({ id: `club-${index + 1}`, code: `c${index + 1}` }));
  const weeks = [20, 21, 22].map((number, index) => ({ id: `week-${number}`, season_id: SEASON, number, deadline_at: new Date(NOW + (index + 1) * 7 * DAY).toISOString() }));
  const matches = weeks.flatMap((week) => Array.from({ length: 10 }, (_, index) => ({
    id: `${week.id}-m${index}`,
    gameweek_id: week.id,
    home_club_id: `club-${index * 2 + 1}`,
    away_club_id: `club-${index * 2 + 2}`,
    kickoff_at: week.deadline_at,
    status: "scheduled",
    home_goals: null,
    away_goals: null,
    postponed: false,
    hold_status: "none",
  })));
  return {
    clubs,
    season_clubs: clubs.map((club) => ({ season_id: SEASON, club_id: club.id })),
    club_translations: clubs.map((club, index) => ({ club_id: club.id, locale: "it", name: `Squadra ${String(index + 1).padStart(2, "0")}`, short_name: `S${index + 1}` })),
    gameweeks: weeks,
    real_matches: matches,
    // Carla e Bruno sono super admin: sono loro a giocare i tornei di prova. Anna è un utente normale.
    profiles: ["anna", "bruno", "carla"].map((name) => ({ id: name, display_name: name, email: `${name}@prova.test`, platform_role: name === "anna" ? "member" : "super_admin" })),
    survivor_tournaments: [],
    survivor_turns: [],
    survivor_players: [],
    survivor_test_matches: [],
    survivor_invites: [],
    survivor_paths: [],
    survivor_rebuys: [],
    survivor_picks: [],
    survivor_events: [],
    survivor_ambassadors: [],
    survivor_venues: [],
    survivor_venue_invites: [],
    survivor_venue_payouts: [],
    vote_imports: [],
  };
}

async function main() {
  const fake = new FakeSupabase(tables());
  process.env.NEXT_PUBLIC_SUPABASE_URL = await fake.start();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "finta";
  const service = await import("../lib/server/survivor/service");
  const { loadSnapshot } = await import("../lib/server/survivor/store");
  const { playerView, adminView } = await import("../lib/survivor/views");

  let total = 0;
  const failures: string[] = [];
  const check = (name: string, got: unknown, want: unknown) => {
    total += 1;
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}: ${JSON.stringify(got)}`);
  };
  const refused = async (name: string, run: () => Promise<unknown>) => {
    total += 1;
    try {
      await run();
      failures.push(`${name}: accettato`);
    } catch (error) {
      if (!(error as { status?: number }).status) failures.push(`${name}: ${(error as Error).message}`);
    }
  };

  // ---------- Torneo vero, sulle giornate di Serie A ----------
  const real = await service.createTournament("admin", { name: "Vero", isTest: false, seasonId: SEASON, startMatchday: 20 }, NOW);
  check("In bozza i giocatori non lo vedono", (await service.playerScreen("anna", null, NOW)).view, null);
  await refused("In bozza non si entra", () => service.enterTournament("anna", real, NOW));
  await service.openTournament("admin", real, NOW);
  let snap = await loadSnapshot(real);
  check("Turni creati dalle giornate 20-22", snap.turns.map((turn) => [turn.number, turn.matchday]), [[1, 20], [2, 21], [3, 22]]);

  await service.enterTournament("anna", real, NOW);
  await service.enterTournament("anna", real, NOW);
  const annaCode = (await service.playerScreen("anna", real, NOW)).view?.inviteCode ?? "";
  check("Il codice è nome più progressivo, e resta quello", [annaCode, (await service.playerScreen("anna", real, NOW)).view?.inviteCode], ["ANNA-1", "ANNA-1"]);
  await refused("Un codice sbagliato non fa entrare", () => service.enterTournament("bruno", real, NOW, "ANNA-9"));
  check("Con il codice sbagliato non si è iscritti", (await loadSnapshot(real)).players.length, 1);
  await service.enterTournament("bruno", real, NOW, " anna1 ");
  snap = await loadSnapshot(real);
  const idOf = (user: string, slot: number) => snap.paths.find((path) => path.slot === slot && path.playerId === snap.players.find((player) => player.userId === user)?.id)?.id ?? "";
  check("L'amico entra ma non ha premuto «Ho pagato»: niente regalo", [Boolean(idOf("anna", 1)), Boolean(idOf("anna", 4)), Boolean(idOf("bruno", 1))], [true, false, true]);
  await refused("Senza «Ho pagato» non si gioca", () => service.savePick("bruno", real, idOf("bruno", 1), "club-5", NOW));
  await refused("Il percorso di un altro non si conferma", () => service.claimPayment("anna", real, idOf("bruno", 1), NOW));
  await service.claimPayment("anna", real, idOf("anna", 1), NOW);
  await service.claimPayment("anna", real, idOf("anna", 1), NOW);
  snap = await loadSnapshot(real);
  check("Anna ha premuto, ma Bruno no: ancora niente regalo", Boolean(idOf("anna", 4)), false);
  await service.enterTournament("dario", real, NOW);
  await service.claimPayment("bruno", real, idOf("bruno", 1), NOW);
  snap = await loadSnapshot(real);
  check("L'amico preme «Ho pagato»: Anna ha il percorso regalo", [Boolean(idOf("anna", 4)), Boolean(idOf("bruno", 4))], [true, false]);
  check("Il regalo si sblocca una volta sola", snap.paths.filter((path) => path.slot >= 4).length, 1);
  const thanks = async (user: string) => playerView(await loadSnapshot(real), user, NOW).paths.map((path) => path.thanksTo);
  check("Anna legge grazie a chi ha il percorso regalo", await thanks("anna"), [null, "bruno"]);
  const trace = adminView(await loadSnapshot(real), NOW).players;
  const traced = (name: string) => trace.find((player) => player.name === name)!;
  check("L'admin vede chi ha invitato chi", [traced("anna").invited, traced("bruno").invitedBy, traced("anna").invitedBy], [[{ name: "bruno", state: "gift" }], "anna", null]);
  await service.addSecondPath("anna", real, NOW);
  snap = await loadSnapshot(real);
  await refused("Il secondo percorso non gioca finché non premi «Ho pagato»", () => service.savePick("anna", real, idOf("anna", 2), "club-3", NOW));
  await service.claimPayment("anna", real, idOf("anna", 2), NOW);
  snap = await loadSnapshot(real);

  await service.savePick("anna", real, idOf("anna", 1), "club-1", NOW);
  await service.savePick("anna", real, idOf("anna", 1), "club-3", NOW);
  await service.savePick("anna", real, idOf("anna", 2), "club-3", NOW);
  await service.savePick("anna", real, idOf("anna", 4), "club-4", NOW);
  await service.savePick("bruno", real, idOf("bruno", 1), "club-5", NOW);
  await refused("Il percorso di un altro non si tocca", () => service.savePick("bruno", real, idOf("anna", 1), "club-7", NOW));
  snap = await loadSnapshot(real);
  check("La scelta cambiata resta una sola", snap.picks.filter((pick) => pick.pathId === idOf("anna", 1)).map((pick) => pick.clubId), ["club-3"]);
  const before = playerView(snap, "bruno", NOW);
  check("Prima della chiusura le scelte altrui non partono", [before.board.round, before.board.rounds.length], [null, 0]);
  check("A turno non risolto Bruno vede solo la sua", before.paths.map((path) => path.pick?.id), ["club-5"]);

  const lock1 = NOW + 7 * DAY;
  await refused("Alla chiusura non si cambia più", () => service.savePick("bruno", real, idOf("bruno", 1), "club-7", lock1));
  await refused("A torneo iniziato non si entra", () => service.enterTournament("carla", real, lock1));
  check("Dopo la chiusura le scelte si vedono", playerView(await loadSnapshot(real), "bruno", lock1).board.round?.entries.filter((entry) => entry.clubId).length, 4);
  await service.advance(real, lock1);
  check("Senza risultati non si elimina nessuno", (await loadSnapshot(real)).paths.every((path) => path.status === "alive"), true);

  // Lettura di fine partita: il tabellone si colora, ma il verdetto aspetta i risultati ufficiali.
  const { saveProvisionalVotes } = await import("../lib/server/provisional-votes");
  await saveProvisionalVotes("week-20", [], { "week-20-m1": [0, 1] });
  await saveProvisionalVotes("week-20", []);
  let live = playerView(await loadSnapshot(real), "bruno", lock1).board;
  check("In diretta: chi ha perso è già tra i caduti", [live.round?.live, live.alive, live.out], [true, 2, 2]);
  check("In diretta: istogramma con persone, percorsi ed esito", live.round?.teams.map((team) => [team.short, team.people, team.paths, team.outcome, team.match]), [
    ["S3", 1, 2, "lost", "S3 0-1 S4"],
    ["S4", 1, 1, "won", "S3 0-1 S4"],
    ["S5", 1, 1, "pending", null],
  ]);
  check("In diretta: passati, eliminati e in attesa", [live.round?.passed, live.round?.out, live.round?.waiting], [1, 2, 1]);
  await service.advance(real, lock1);
  check("Il risultato provvisorio non elimina nessuno", (await loadSnapshot(real)).paths.every((path) => path.status === "alive"), true);

  // Turno 1: vincono le squadre dispari in casa. club-3 e club-5 vincono, club-4 perde.
  for (const match of fake.tables.real_matches.filter((row) => row.gameweek_id === "week-20")) {
    Object.assign(match, { status: "finished", home_goals: 1, away_goals: 0 });
  }
  await service.advance(real, lock1 + DAY);
  snap = await loadSnapshot(real);
  check("Fuori solo chi aveva la squadra sconfitta", snap.paths.filter((path) => path.status === "out").map((path) => [path.id === idOf("anna", 4), path.eliminatedTurn]), [[true, 1]]);

  await service.addRebuy("admin", real, idOf("anna", 4), lock1 + DAY);
  live = await service.playerBoard("anna", real, 1, lock1 + DAY);
  check("Turno passato: il rientro non cancella l'eliminazione", [live.round?.turn, live.round?.live, live.round?.passed, live.round?.out, live.alive, live.out], [1, false, 3, 1, 4, 0]);
  snap = await loadSnapshot(real);
  check("Il rientro rimette in gioco e resta da pagare", [snap.paths.every((path) => path.status === "alive"), snap.rebuys.map((rebuy) => [rebuy.eliminatedTurn, rebuy.paid])], [true, [[1, false]]]);
  await refused("La stessa squadra non torna", () => service.savePick("anna", real, idOf("anna", 1), "club-3", lock1 + DAY));

  // Turno 2: Anna perde tutto, Bruno vince.
  await service.savePick("anna", real, idOf("anna", 1), "club-2", lock1 + DAY);
  await service.savePick("anna", real, idOf("anna", 2), "club-6", lock1 + DAY);
  await service.savePick("bruno", real, idOf("bruno", 1), "club-7", lock1 + DAY);
  for (const match of fake.tables.real_matches.filter((row) => row.gameweek_id === "week-21")) {
    Object.assign(match, { status: "finished", home_goals: 2, away_goals: 0 });
  }
  const lock2 = NOW + 14 * DAY;
  await service.advance(real, lock2 + DAY);
  check("Con i rientri ancora possibili il torneo resta aperto", (await loadSnapshot(real)).tournament.status, "open");
  check("Chi non ha premuto «Ho pagato» non viene eliminato", (await loadSnapshot(real)).paths.filter((path) => path.playerId === (snap.players.find((player) => player.userId === "dario")?.id)).map((path) => [path.status, path.eliminatedTurn]), [["alive", null]]);
  {
    const after = await loadSnapshot(real);
    const turn2 = after.turns.find((item) => item.number === 2)!;
    const forgotten = after.picks.find((pick) => pick.pathId === idOf("anna", 4) && pick.turnId === turn2.id);
    check("Chi ha pagato e non sceglie riceve la prima squadra libera in ordine alfabetico", [forgotten?.clubId, forgotten?.outcome], ["club-1", "won"]);
    check("La scelta d'ufficio conta: la squadra ha vinto e il percorso passa", after.paths.find((path) => path.id === idOf("anna", 4))?.status, "alive");
  }

  const lock3 = NOW + 21 * DAY;
  await service.advance(real, lock3);
  snap = await loadSnapshot(real);
  // Il percorso di Anna ha ricevuto la squadra d'ufficio e ha vinto: sono vivi in due, il torneo continua.
  check("Con due giocatori vivi il torneo resta aperto", [snap.tournament.status, snap.tournament.result], ["open", null]);

  const favourites = (await service.playerBoard("anna", real, null, lock3)).favourites;
  check("Le più scelte sommano i turni chiusi", [favourites[0].short, favourites[0].picks, favourites.reduce((sum, team) => sum + team.picks, 0), favourites.reduce((sum, team) => sum + team.out, 0)], ["S1", 2, 10, 3]);

  await service.reopenLastTurn("admin", real);
  snap = await loadSnapshot(real);
  check("Riaperto l'ultimo turno, tornano in gioco", [snap.tournament.status, snap.paths.filter((path) => path.status === "alive").length], ["open", 5]);

  // ---------- Torneo di prova ----------
  const test = await service.createTournament("admin", { name: "Prova", isTest: true, seasonId: SEASON, startMatchday: null }, NOW);
  await service.addFakePlayers(test, 5, NOW);
  await service.enterTournament("carla", test, NOW);
  const normal = await service.playerScreen("anna", test, NOW);
  check("Un utente normale non vede il torneo di prova", [normal.tournaments.some((item) => item.isTest), normal.view?.tournament.isTest ?? false], [false, false]);
  await refused("Un utente normale non entra nel torneo di prova", () => service.enterTournament("anna", test, NOW));
  await refused("Né ne legge il tabellone", () => service.playerBoard("anna", test, null, NOW));
  check("Il super admin lo vede", (await service.playerScreen("carla", test, NOW)).view?.tournament.isTest, true);
  snap = await loadSnapshot(test);
  check("Prova: cinque finti e un vero, un turno di dieci partite", [snap.players.length, snap.turns.length, snap.turns[0].matches.length], [6, 1, 10]);
  // L'admin dà una vita in più: da referral è la seconda, gratis, e lo vedono tutti e due.
  const lives = async () => playerView(await loadSnapshot(test), "carla", NOW).paths.map((path) => path.label);
  const carla = (await loadSnapshot(test)).players.find((player) => player.userId === "carla")!;
  // Il regalo dato a mano avvisa chi lo riceve. Fuori dal sito l'invio è finto: finisce nel registro.
  const notices = async (run: () => Promise<unknown>) => {
    const info = console.info;
    const lines: string[] = [];
    console.info = (line: unknown) => void lines.push(String(line));
    try {
      await run();
    } finally {
      console.info = info;
    }
    return lines.filter((line) => line.includes("nuovo percorso disponibile")).length;
  };
  check("Percorso regalo dato a mano: parte l'avviso", await notices(() => service.adminAddPath("admin", test, carla.id, true, NOW)), 1);
  // Il percorso dato a mano: l'admin dice grazie a chi.
  const friend = await (async () => {
    await service.enterTournament("bruno", test, NOW);
    return (await loadSnapshot(test)).players.find((player) => player.userId === "bruno")!;
  })();
  const gifted = (await loadSnapshot(test)).paths.find((path) => path.playerId === carla.id && path.slot === 4)!;
  await refused("Il nome si mette solo sui referral", async () => service.setBroughtBy("admin", test, (await loadSnapshot(test)).paths.find((path) => path.playerId === carla.id && path.slot === 1)!.id, "bruno", NOW));
  await refused("Nessuno porta se stesso", () => service.setBroughtBy("admin", test, gifted.id, "carla", NOW));
  await service.setBroughtBy("admin", test, gifted.id, "bruno", NOW + 5);
  const shown = async () => playerView(await loadSnapshot(test), "carla", NOW).paths.map((path) => path.thanksTo);
  check("Il nome messo dall'admin si legge", await shown(), [null, "bruno"]);
  await refused("Un nome già messo non si sovrascrive", () => service.setBroughtBy("admin", test, gifted.id, "bruno", NOW));
  await service.removeBroughtBy("admin", test, gifted.id);
  check("Tolto il nome, il percorso resta", await shown(), [null, null]);
  fake.tables.survivor_players = fake.tables.survivor_players.filter((player) => player.id !== friend.id);
  fake.tables.survivor_paths = fake.tables.survivor_paths.filter((path) => path.player_id !== friend.id);
  const row = adminView(await loadSnapshot(test), NOW).players.find((player) => player.id === carla.id)!;
  check("Vita da referral: la prima è già a posto e ne resta un'altra", [await lives(), row.paths.map((path) => [path.referral, path.paid]), row.canAddReferral], [["Percorso 1", "Percorso 2 · referral"], [[false, false], [true, true]], true]);
  await service.adminAddPath("admin", test, carla.id, true, NOW);
  check("Due vite da referral", await lives(), ["Percorso 1", "Percorso 2 · referral", "Percorso 3 · referral"]);
  await refused("Non esiste un terzo referral", () => service.adminAddPath("admin", test, carla.id, true, NOW));
  check("Percorso a pagamento dato a mano: nessun avviso di regalo", await notices(() => service.adminAddPath("admin", test, carla.id, false, NOW)), 0);
  await service.adminAddPath("admin", test, carla.id, false, NOW);
  check("Tre a pagamento e due referral: cinque percorsi", await lives(), ["Percorso 1", "Percorso 2", "Percorso 3", "Percorso 4 · referral", "Percorso 5 · referral"]);
  await refused("Non esiste un sesto percorso", () => service.adminAddPath("admin", test, carla.id, false, NOW));
  const other = (await loadSnapshot(test)).players.find((player) => player.id !== carla.id)!;
  await service.adminAddPath("admin", test, other.id, false, NOW);
  const second = (await loadSnapshot(test)).paths.find((path) => path.playerId === other.id && path.slot === 2)!;
  await service.setReferral("admin", test, second.id, true, NOW);
  const moved = (await loadSnapshot(test)).paths.find((path) => path.id === second.id)!;
  check("Il secondo percorso si segna come referral", [moved.slot, moved.paid], [4, true]);
  await service.setReferral("admin", test, second.id, false, NOW);
  const back = (await loadSnapshot(test)).paths.find((path) => path.id === second.id)!;
  check("E si può tornare indietro", [back.slot, back.paid], [2, false]);
  fake.tables.survivor_paths = fake.tables.survivor_paths.filter((path) => path.id !== second.id && !(path.player_id === carla.id && path.slot !== 1));

  await service.randomPicks(test, false, NOW);
  check("Prova: tutti hanno una scelta", (await loadSnapshot(test)).picks.length, 6);
  await service.closeTestTurn(test, NOW);
  await refused("A turno chiuso non si aggiungono vite", () => service.adminAddPath("admin", test, carla.id, false, NOW + 1));
  await refused("Prova: a turno chiuso non si aggiungono finti", () => service.addFakePlayers(test, 1, NOW + 1));
  await service.randomResults(test);
  await service.advance(test, NOW + 1);
  snap = await loadSnapshot(test);
  check("Prova: turno risolto", snap.turns[0].settledAt !== null, true);
  check("Prova: ogni scelta ha un esito", snap.picks.every((pick) => pick.outcome !== "pending"), true);

  for (let round = 0; round < 30 && (await loadSnapshot(test)).tournament.status === "open"; round += 1) {
    const turn = adminView(await loadSnapshot(test), NOW).turn;
    if (turn && !turn.closed) {
      await service.randomPicks(test, false, NOW);
      await service.closeTestTurn(test, NOW);
    }
    await service.randomResults(test);
    await service.advance(test, NOW + 1);
  }
  snap = await loadSnapshot(test);
  check("Prova: si arriva a un vincitore", [snap.tournament.status, (snap.tournament.result?.pathIds.length ?? 0) > 0], ["finished", true]);

  // ---------- Tanta gente ----------
  const crowd = await service.createTournament("admin", { name: "Folla", isTest: true, seasonId: SEASON, startMatchday: null }, NOW);
  await service.addFakePlayers(crowd, 300, NOW);
  await service.randomPicks(crowd, false, NOW);
  await service.closeTestTurn(crowd, NOW);
  for (const match of (await loadSnapshot(crowd)).turns[0].matches) await service.setTestScore(crowd, match.id, "home");
  const board = (await service.playerScreen("carla", crowd, NOW + 1)).view?.board;
  const passed = board?.round?.passed ?? -1;
  check("300 giocatori: ognuno compare nel tabellone", [board?.round?.entries.length, board?.alive, passed + (board?.out ?? 0)], [300, passed, 300]);
  check("300 giocatori: le persone dell'istogramma tornano", board?.round?.teams.reduce((sum, team) => sum + team.people, 0), 300);
  await service.advance(crowd, NOW + 1);
  snap = await loadSnapshot(crowd);
  check("300 giocatori: il verdetto vale per tutti", [snap.paths.filter((path) => path.status === "alive").length, snap.picks.filter((pick) => pick.outcome === "pending").length], [passed, 0]);
  check("300 giocatori: il pannello admin si prepara", adminView(snap, NOW + 1).players.length, 300);
  await service.deleteTournament(crowd);

  const seen = JSON.stringify(await service.playerScreen("carla", real, NOW));
  check("Ai giocatori non arrivano le email", seen.includes("@"), false);

  await service.deleteTournament(test);
  await refused("Un torneo vero con giocatori non si cancella", () => service.deleteTournament(real));

  // Omonimi, nome e cognome, e chi partecipa già.
  const { nextCode } = await import("../lib/survivor/invite");
  check("Codice con nome, cognome, accenti e omonimi", [
    nextCode({ firstName: "Niccolò", lastName: "D'Amico", username: "x" }, []),
    nextCode({ username: "pol92" }, ["POL92-1", "pol92-2"]),
  ], ["NICCOLODAMICO-1", "POL92-3"]);

  const linkId = await service.createTournament("admin", { name: "Pagato", isTest: false, seasonId: SEASON, startMatchday: 20 }, NOW);
  await service.openTournament("admin", linkId, NOW);
  await service.enterTournament("anna", linkId, NOW);
  const link = (await service.playerScreen("anna", linkId, NOW)).view?.inviteCode ?? "";
  await service.enterTournament("carla", linkId, NOW, link);
  const carlaId = fake.tables.survivor_players.find((player) => player.tournament_id === linkId && player.user_id === "carla")?.id;
  await service.claimPayment("carla", linkId, (await loadSnapshot(linkId)).paths.find((path) => path.playerId === carlaId)!.id, NOW);

  // «Pagato» dell'admin mette in gioco il percorso e vale per il regalo.
  await service.enterTournament("bruno", linkId, NOW, link);
  const of = async (user: string) => {
    const data = await loadSnapshot(linkId);
    const id = data.players.find((player) => player.userId === user)?.id;
    return data.paths.filter((path) => path.playerId === id).sort((a, b) => a.slot - b.slot);
  };
  await service.setPaid("admin", linkId, (await of("bruno"))[0].id, true, NOW);
  check("Segnato pagato dall'admin: il percorso gioca e il regalo arriva", [(await of("bruno"))[0].unclaimed, (await of("anna")).map((path) => path.slot)], [false, [1, 4, 5]]);
  const annaPath = (await of("anna"))[0].id;
  await service.setPaid("admin", linkId, annaPath, true, NOW + 8 * DAY);
  check("A torneo iniziato «Pagato» non fa entrare", [(await of("anna"))[0].unclaimed, (await of("anna"))[0].paid], [true, true]);
  await refused("A torneo iniziato «Ho pagato» è rifiutato", () => service.claimPayment("anna", linkId, annaPath, NOW + 8 * DAY));
  for (const match of fake.tables.real_matches.filter((row) => row.gameweek_id === "week-20")) {
    Object.assign(match, { status: "finished", home_goals: 2, away_goals: 0 });
  }
  await service.advance(linkId, NOW + 8 * DAY);
  check("Dopo il calcolo resta fuori, senza turni da eliminato", [(await of("anna"))[0].unclaimed, (await of("anna"))[0].eliminatedTurn], [true, null]);
  await refused("Anche dal turno 2 «Ho pagato» è rifiutato", () => service.claimPayment("anna", linkId, annaPath, NOW + 8 * DAY));
  check("Il giocatore lo vede come fuori", (await service.playerScreen("anna", linkId, NOW + 8 * DAY)).view?.paths[0].missed, true);

  // La classifica inviti: oltre i due regali si continua a contare, ma solo le quote confermate.
  const prize = await service.createTournament("admin", { name: "Inviti", isTest: false, seasonId: SEASON, startMatchday: 20 }, NOW);
  await service.openTournament("admin", prize, NOW);
  await service.enterTournament("anna", prize, NOW);
  const prizeCode = (await service.playerScreen("anna", prize, NOW)).view?.inviteCode ?? "";
  for (const friend of ["bruno", "carla", "dario"]) await service.enterTournament(friend, prize, NOW, prizeCode);
  const pathsOf = async (user: string) => {
    const data = await loadSnapshot(prize);
    const id = data.players.find((player) => player.userId === user)?.id;
    return data.paths.filter((path) => path.playerId === id);
  };
  const mineNow = async () => (await service.playerScreen("anna", prize, NOW)).view!;
  const rankNow = async () => adminView(await loadSnapshot(prize), NOW).ranking.map((row) => [row.position, row.name, row.confirmed, row.waiting.length]);
  await service.claimPayment("bruno", prize, (await pathsOf("bruno"))[0].id, NOW);
  check("«Ho pagato» da solo non conta in classifica", await rankNow(), [[1, "anna", [], 3]]);
  for (const friend of ["bruno", "carla", "dario"]) await service.setPaid("admin", prize, (await pathsOf(friend))[0].id, true, NOW);
  check("Tre portati e confermati, con due soli regali", [await rankNow(), (await pathsOf("anna")).length], [[[1, "anna", ["bruno", "carla", "Giocatore"], 0]], 3]);
  const afterGifts = await mineNow();
  check("A regali finiti il codice resta e il conto si vede", [afterGifts.inviteCode, afterGifts.giftsDone, afterGifts.invites], [prizeCode, true, { confirmed: 3, waiting: 0 }]);
  await service.addSecondPath("bruno", prize, NOW);
  await service.setPaid("admin", prize, (await pathsOf("bruno")).find((path) => path.slot === 2)!.id, true, NOW);
  check("Chi compra due percorsi vale una persona", (await mineNow()).invites.confirmed, 3);
  await service.setExcluded("admin", prize, (await pathsOf("dario"))[0].id, true);
  check("Un percorso escluso non conta", (await mineNow()).invites, { confirmed: 2, waiting: 0 });
  const brunoCode = (await service.playerScreen("bruno", prize, NOW)).view?.inviteCode ?? "";
  await service.enterTournament("carla", prize, NOW, brunoCode);
  check("Chi partecipa già non conta per un secondo codice", (await rankNow()).map((row) => row[1]), ["anna"]);

  // La copia per le schermate: letta una volta, buttata a ogni salvataggio.
  const readsOf = async (run: () => Promise<unknown>) => {
    const before = fake.calls.length;
    await run();
    return fake.calls.slice(before).filter((call) => call.table === "survivor_picks").length;
  };
  const look = (since = 0) => () => service.playerBoard("carla", linkId, null, NOW, since);
  await look()();
  check("Il secondo che guarda non rilegge il torneo", await readsOf(look()), 0);
  check("Chi ha appena salvato rilegge", (await readsOf(look(Date.now() + 1000))) > 0, true);
  await service.setPaid("admin", linkId, (await of("carla"))[0].id, true, NOW);
  check("Dopo un salvataggio si rilegge", (await readsOf(look())) > 0, true);

  const { candidatesFor } = await import("../lib/survivor/labels");
  const people = [
    { playerId: "p1", userId: "u1", inviterPlayerId: null },
    { playerId: "p2", userId: "u2", inviterPlayerId: "p1" },
    { playerId: "p3", userId: "u3", inviterPlayerId: "p2" },
  ];
  check("«Grazie a chi»: mai sé stesso né chi è stato invitato da altri", candidatesFor(people, "p1").map((item) => item.userId), ["u2"]);

  // Ambassador: niente percorsi in regalo, si contano le persone e l'admin segna «Pagato».
  const ambassadors = await import("../lib/server/survivor/ambassador");
  const amb = await service.createTournament("admin", { name: "Ambassador", isTest: false, seasonId: SEASON, startMatchday: 20 }, NOW + 1000);
  await service.openTournament("admin", amb, NOW);
  await service.enterTournament("anna", amb, NOW);
  const screenOf = async (user: string) => (await service.playerScreen(user, amb, NOW)).ambassador;
  const ambPaths = async (user: string) => {
    const data = await loadSnapshot(amb);
    const id = data.players.find((player) => player.userId === user)?.id;
    return data.paths.filter((path) => path.playerId === id);
  };
  const who = { firstName: "Anna", lastName: "Rossi", phone: "333 000 0001", code: "annabar" };
  check("Chi è iscritto può chiedere di diventare Ambassador", (await screenOf("anna"))?.canApply, true);
  await refused("Senza cellulare la richiesta non parte", () => ambassadors.requestAmbassador("anna", amb, { ...who, phone: "" }, NOW));
  await refused("Un codice troppo corto non va", () => ambassadors.requestAmbassador("anna", amb, { ...who, code: "ab" }, NOW));
  await ambassadors.requestAmbassador("anna", amb, who, NOW);
  check("Nome e cellulare finiscono nel profilo", fake.tables.profiles.filter((row) => row.id === "anna").map((row) => [row.first_name, row.last_name, row.phone]), [["Anna", "Rossi", "3330000001"]]);
  await refused("Una seconda richiesta è rifiutata", () => ambassadors.requestAmbassador("anna", amb, who, NOW));
  check("Il riquadro conta le richieste da approvare", await ambassadors.ambassadorCounts(), { pending: 1, approved: 0 });
  await service.enterTournament("bruno", amb, NOW);
  await refused("Un codice già richiesto è preso", () => ambassadors.requestAmbassador("bruno", amb, { ...who, code: "ANNA-BAR" }, NOW));

  const requestId = (await ambassadors.ambassadorAdminList(NOW)).pending[0].id;
  await ambassadors.decideAmbassador("admin", requestId, true, NOW);
  check("Approvato: il codice è quello scelto, e resta", [(await service.playerScreen("anna", amb, NOW)).view?.inviteCode, (await service.playerScreen("anna", amb, NOW)).view?.inviteCode], ["ANNABAR", "ANNABAR"]);
  await service.enterTournament("carla", amb, NOW, "annabar");
  await service.enterTournament("dario", amb, NOW, "annabar");
  await service.claimPayment("carla", amb, (await ambPaths("carla"))[0].id, NOW);
  check("Un Ambassador non riceve percorsi in regalo", (await ambPaths("anna")).map((path) => path.slot), [1]);
  await service.setPaid("admin", amb, (await ambPaths("carla"))[0].id, true, NOW);
  check("L'Ambassador vede chi ha portato e chi è confermato", (await screenOf("anna"))?.people, [{ name: "carla", paid: true }, { name: "Giocatore", paid: false }]);
  await ambassadors.setAmbassadorPaid("admin", requestId, true, NOW);
  const listed = (await ambassadors.ambassadorAdminList(NOW)).approved[0];
  check("Il pannello mostra nome vero, persone e «Pagato»", [listed.name, listed.people.length, listed.paid], ["Anna Rossi", 2, true]);

  // Richiesta rifiutata: i regali maturati nell'attesa tornano.
  await ambassadors.requestAmbassador("bruno", amb, { ...who, code: "BRUNO1X" }, NOW);
  const brunoInvite = (await service.playerScreen("bruno", amb, NOW)).view?.inviteCode ?? "";
  await service.enterTournament("elena", amb, NOW, brunoInvite);
  await service.claimPayment("elena", amb, (await ambPaths("elena"))[0].id, NOW);
  check("In attesa di risposta il regalo non parte", (await ambPaths("bruno")).length, 1);
  await ambassadors.decideAmbassador("admin", (await ambassadors.ambassadorAdminList(NOW)).pending[0].id, false, NOW);
  check("Rifiutato: il percorso in regalo arriva", (await ambPaths("bruno")).map((path) => path.slot).sort(), [1, 4]);
  check("Con un regalo già preso non si può più chiedere", (await screenOf("bruno")), null);

  // Ambassador senza iscriversi: niente percorsi, niente quota, non sta fra i giocatori.
  check("Chi non è iscritto può chiedere", (await screenOf("gino"))?.canApply, true);
  await ambassadors.requestAmbassador("gino", amb, { ...who, code: "GINOBAR" }, NOW);
  await ambassadors.decideAmbassador("admin", (await ambassadors.ambassadorAdminList(NOW)).pending[0].id, true, NOW);
  const gino = (await service.playerScreen("gino", amb, NOW)).view!;
  check("Resta non iscritto, col suo codice, e può ancora entrare", [gino.entered, gino.canEnter, gino.paths.length, gino.inviteCode], [false, true, 0, "GINOBAR"]);
  check("Non compare fra i giocatori dell'admin", adminView(await loadSnapshot(amb), NOW).players.some((player) => player.code === "GINOBAR"), false);
  await service.enterTournament("fabio", amb, NOW, "ginobar");
  await service.setPaid("admin", amb, (await ambPaths("fabio"))[0].id, true, NOW);
  check("Chi porta senza giocare viene contato", (await screenOf("gino"))?.people, [{ name: "Giocatore", paid: true }]);
  await service.enterTournament("gino", amb, NOW);
  check("Se poi decide di giocare, entra", (await ambPaths("gino")).map((path) => path.slot), [1]);

  // Tabella non ancora creata: il gioco funziona e la funzione resta spenta.
  const kept = fake.tables.survivor_ambassadors;
  delete fake.tables.survivor_ambassadors;
  const without = await service.playerScreen("anna", amb, NOW);
  check("Senza la tabella Ambassador si gioca lo stesso", [Boolean(without.view), without.ambassador, await ambassadors.ambassadorCounts()], [true, null, null]);
  fake.tables.survivor_ambassadors = kept;

  // ---------- Avviso di nuovo iscritto: gli account vecchi hanno l'email solo nei dati di accesso ----------
  const entryNotice = async (id: string, username: string, login: string | null) => {
    fake.tables.profiles.push({ id, display_name: username, email: null, platform_role: "member" });
    if (login) (fake.tables.auth_users ??= []).push({ id, email: login });
    const info = console.info;
    let text = "";
    console.info = (line: unknown) => { text += `${String(line)}\n`; };
    try {
      await service.enterTournament(id, amb, NOW);
      for (let tries = 0; tries < 100 && !text.includes(username); tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      console.info = info;
    }
    return [text.includes(`Username: ${username}`), text.includes("Email: "), login !== null && text.includes(`Email: ${login}`)];
  };
  check("Avviso: email presa dai dati di accesso", await entryNotice("11111111-1111-4111-8111-111111111111", "vecchio1", "vecchio@example.com"), [true, true, true]);
  check("Avviso: se l'email non si legge parte lo stesso", await entryNotice("22222222-2222-4222-8222-222222222222", "vecchio2", null), [true, false, false]);

  // ---------- Nome e cognome a chi non li ha mai scritti ----------
  const { missingName, saveName } = await import("../lib/server/player-name");
  fake.tables.profiles.push({ id: "senza", display_name: "senza", first_name: "Ugo", last_name: null });
  check("Manca il cognome: si chiede, col nome già scritto", await missingName("senza"), { firstName: "Ugo", lastName: "" });
  await refused("Senza cognome non si salva", () => saveName("senza", { firstName: "Ugo", lastName: " " }));
  await refused("Un nome che non è testo non si salva", () => saveName("senza", { firstName: 7, lastName: "Neri" }));
  await refused("Senza profilo non si finge di salvare", () => saveName("nessuno", { firstName: "Ugo", lastName: "Neri" }));
  await saveName("senza", { firstName: " Ugo ", lastName: "De  Neri" });
  check("Salvati puliti, e solo i suoi", fake.tables.profiles.filter((row) => row.last_name === "De Neri").map((row) => [row.id, row.first_name]), [["senza", "Ugo"]]);
  check("Con nome e cognome non si chiede più", await missingName("senza"), null);

  // ---------- Locali col QR ----------
  await runVenueChecks(check, SEASON, NOW);

  // Sito pubblicato ma file del database non ancora eseguito.
  delete fake.tables.survivor_tournaments;
  const notReady = await service.playerScreen("anna", null, NOW).then(() => "nessun errore", (error: Error) => error.message);
  check("Senza tabelle si legge un messaggio semplice", notReady, "Il database di Survivor non è ancora pronto.");

  await fake.stop();
  for (const failure of failures) console.log(`- ${failure}`);
  console.log(`Survivor, partita intera: ${failures.length === 0 ? "PASSED" : "FAILED"} ${total - failures.length}/${total}`);
  process.exit(failures.length > 0 ? 1 : 0);
}

main().catch((error: unknown) => {
  console.log(`- ${error instanceof Error ? error.stack : String(error)}`);
  console.log("Survivor, partita intera: FAILED 0/1");
  process.exit(1);
});
