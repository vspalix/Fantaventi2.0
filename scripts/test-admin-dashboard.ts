// La Dashboard admin: quali problemi segnala e come conta le persone. Solo calcoli, con dati inventati.
import { pathToFileURL } from "node:url";
import { activeAdminTab, ADMIN_GROUPS, ADMIN_TABS } from "../lib/admin-area";
import { gamePeople, pathDue, pathPaid, spentText, playerSurvivorSummary, pronosticoTodo, survivorSummary, type SurvivorPath } from "../lib/admin-games";
import { adminDestination, gameSection, gameSectionHref, playerDestination } from "../lib/admin-switch";
import { auditArea, auditText } from "../lib/admin-audit-labels";
import { nextVisit, visitDays } from "../lib/access-days";
import { queryUsers } from "../lib/user-query";
import { findProblems, signupBars, signupSeries, matchProgress, summarizePeople, type DashboardRead, type ProblemInput } from "../lib/admin-dashboard";
import { matchBadge, matchState, nextStep, officialVotesFrom, overdueWeeks, pickCurrentWeek, voteState, weekStatusLabel, type MatchHold } from "../lib/admin-matchday";

type Case = { name: string; pass: boolean; detail: string };

const NOW = Date.parse("2026-11-28T11:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
const ahead = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

const read = (key: string, kind: string, outcome: string, hours: number, weekId: string | null = "w13"): DashboardRead => ({ key, kind, outcome, startedAt: ago(hours), weekId });

const calm: ProblemInput = {
  now: NOW,
  maintenance: false,
  autoReads: true,
  week: { id: "w13", number: 13, status: "open", deadlineAt: ahead(72), },
  matches: [{ status: "scheduled", kickoffAt: ahead(74), held: false }],
  reads: [read("cal:today", "calendar", "ok", 3, null)],
  lastReadAt: ago(3),
  availability: { manual: false, lastSyncAt: ago(5), unmatched: 0 },
  missingLineups: 4,
};

export function runAdminDashboardChecks() {
  const cases: Case[] = [];
  const add = (name: string, pass: boolean, detail = "") => cases.push({ name, pass, detail });
  const ids = (patch: Partial<ProblemInput>) => findProblems({ ...calm, ...patch }).map((problem) => problem.id).join(",");
  const expect = (name: string, patch: Partial<ProblemInput>, wanted: string) => add(name, ids(patch) === wanted, ids(patch) || "nessuno");

  expect("Tutto regolare: nessun avviso, anche con formazioni mancanti lontano dalla scadenza", {}, "");
  expect("Manutenzione accesa", { maintenance: true }, "maintenance");
  expect("Letture automatiche spente", { autoReads: false, lastReadAt: ago(90) }, "auto-off");
  expect("Sveglie ferme oltre 28 ore", { lastReadAt: ago(29), reads: [] }, "silent");
  expect("Lettura di 27 ore fa: ancora regolare", { lastReadAt: ago(27) }, "");
  expect("Lettura dei voti fallita", { reads: [read("v1", "fulltime", "error", 2)] }, "read-votes");
  expect("Fallita ma poi riuscita al secondo tentativo", { reads: [read("v1", "fulltime", "ok", 1), read("v1", "fulltime", "error", 2)] }, "");
  expect("Intervallo fallito, voti letti dopo: risolto", { reads: [read("v2", "morning", "ok", 1), read("v1", "halftime", "error", 12)] }, "");
  expect("Una lettura riuscita di un'altra giornata non basta", { reads: [read("v2", "morning", "ok", 1, "w12"), read("v1", "fulltime", "error", 2)] }, "read-votes");
  expect("Calendario e calcolo falliti", { reads: [read("cal:today", "calendar", "alert", 2, null), read("calc:w13", "calc", "error", 1)] }, "read-calendar,read-calc");
  expect("Voti non ancora pronti non è un guasto", { reads: [read("v1", "fulltime", "not_ready", 1)] }, "");

  const finished = [{ status: "finished", kickoffAt: ago(30), held: false }];
  expect("Partite finite da un giorno e giornata non calcolata", { week: { id: "w13", number: 13, status: "locked", deadlineAt: ago(80) }, matches: finished }, "to-calculate");
  expect("Giornata calcolata: nessun avviso", { week: { id: "w13", number: 13, status: "scored", deadlineAt: ago(80) }, matches: finished }, "");
  expect(
    "Turno finito da un giorno con una partita senza voti ufficiali, più una rinviata",
    { week: { id: "w13", number: 13, status: "locked", deadlineAt: ago(40) }, matches: [{ status: "locked", kickoffAt: ago(30), held: false }, { status: "scheduled", kickoffAt: ago(6), held: true }] },
    "stuck,held",
  );
  expect(
    "Nel fine settimana le partite non ancora ufficiali sono normali",
    { week: { id: "w13", number: 13, status: "locked", deadlineAt: ago(16) }, matches: [{ status: "locked", kickoffAt: ago(15), held: false }, { status: "scheduled", kickoffAt: ahead(30), held: false }] },
    "",
  );
  const progress = matchProgress([
    { status: "locked", kickoffAt: ago(15), held: false },
    { status: "scheduled", kickoffAt: ago(1), held: false },
    { status: "scheduled", kickoffAt: ahead(3), held: false },
    { status: "scheduled", kickoffAt: ago(15), held: true },
    { status: "finished", kickoffAt: ago(1), held: false },
  ], NOW);
  add("Partite giocate e in corso dall'orario", progress.total === 5 && progress.played === 2 && progress.live === 1, JSON.stringify(progress));
  expect("Formazioni mancanti a meno di un giorno dalla scadenza", { week: { id: "w13", number: 13, status: "open", deadlineAt: ahead(5) } }, "lineups");
  expect("Dopo la scadenza non si segnala più chi manca", { week: { id: "w13", number: 13, status: "locked", deadlineAt: ago(1) } }, "");
  expect("Indisponibili vecchi e da abbinare", { availability: { manual: false, lastSyncAt: ago(40), unmatched: 2 } }, "injuries-stale,injuries-unmatched");
  expect("Indisponibili manuali: l'età non conta", { availability: { manual: true, lastSyncAt: ago(400), unmatched: 0 } }, "");
  expect("I guasti vengono prima delle cose da tenere d'occhio", { maintenance: true, availability: { manual: false, lastSyncAt: ago(1), unmatched: 1 }, autoReads: false }, "maintenance,auto-off,injuries-unmatched");
  const soon = findProblems({ ...calm, week: { id: "w13", number: 13, status: "open", deadlineAt: ahead(0.5) }, missingLineups: 1 })[0];
  add("Testi al singolare", soon?.title === "1 squadra senza formazione" && soon.detail === "Si chiude tra meno di un'ora.", `${soon?.title} / ${soon?.detail}`);

  const account = (id: string, days: number, email = `${id}@esempio.it`) => ({ id, email, createdAt: ago(days * 24) });
  const people = summarizePeople(
    [account("a", 1), account("b", 10), account("c", 200), account("t", 1, "tester1@fantaventi.test")],
    ["a", "a", "t"],
    ["a", "b", "b"],
    ["a", "c", "t"],
    NOW,
  );
  add("Gli account di prova non sono persone", people.users === 3 && people.testUsers === 1, JSON.stringify(people));
  add("Nuovi della settimana e giorno per giorno", people.newThisWeek === 1 && people.signups.daily.reduce((sum, count) => sum + count, 0) === 3 && people.signups.daily.length > 1, JSON.stringify(people.signups));
  const series = signupSeries([Date.parse("2026-11-30T23:30:00Z"), Date.parse("2026-12-03T10:00:00Z")], Date.parse("2026-11-29T10:00:00Z"), Date.parse("2026-12-04T10:00:00Z"));
  add("Grafico iscritti: dal giorno di apertura, con il giorno italiano", series.since === "2026-11-29" && series.daily.join() === "0,0,1,0,1,0", JSON.stringify(series));
  add("Grafico iscritti: per settimana dal lunedì e per mese", signupBars(series, "week").map((bar) => bar.count).join() === "0,2" && signupBars(series, "month").map((bar) => bar.count).join() === "0,2" && signupBars(series, "day").length === 6);
  const first = nextVisit(null, "2026-12-01")!;
  const again = nextVisit(first, "2026-12-03")!;
  add("Accessi: una riga al giorno, contati sugli ultimi 30", nextVisit(first, "2026-12-01") === null && visitDays(again, "2026-12-03") === 2 && visitDays(again, "2026-12-31") === 1 && visitDays(again, "2027-03-01") === 0);
  const people3 = [{ id: "mai", lastAccess: null, visitDays: 0 }, { id: "ieri", lastAccess: "2026-12-14", visitDays: 9 }, { id: "vecchio", lastAccess: "2026-12-01", visitDays: 1 }];
  add("Utenti: chi non entra da 10 giorni e i più assidui", queryUsers(people3, "inactive", 10, "2026-12-15").map((one) => one.id).join() === "mai,vecchio" && queryUsers(people3, "frequent", 10, "2026-12-15").map((one) => one.id).join() === "ieri,vecchio");
  add("Quote pagate e totale speso", pathPaid({ paid: true, referral: false, rebuys: [{ paid: true }, { paid: false }] }) === 2 && pathPaid({ paid: true, referral: true, rebuys: [] }) === 0 && spentText(3, 10) === "30 €" && spentText(1, null) === "1 quota");
  add("Ogni persona conta una volta", people.playing === 1 && people.withPush === 2 && people.withoutGame === 1, JSON.stringify(people));

  const weeks = [{ number: 11, status: "final" }, { number: 12, status: "scored" }, { number: 13, status: "locked" }, { number: 14, status: "open" }];
  add("Giornata: si apre quella dopo l'ultima calcolata", pickCurrentWeek(weeks)?.number === 13 && pickCurrentWeek(weeks.slice(0, 2))?.number === 12 && pickCurrentWeek([]) === null);
  add("Giornata: dopo la scadenza è in corso", weekStatusLabel("open", true) === "In corso" && weekStatusLabel("open", false) === "Formazioni aperte" && weekStatusLabel("scored", true) === "Calcolata");
  const states = [
    matchState({ status: "scheduled", kickoffAt: ahead(2), hold: "none" }, NOW),
    matchState({ status: "locked", kickoffAt: ago(1), hold: "none" }, NOW),
    matchState({ status: "locked", kickoffAt: ago(5), hold: "none" }, NOW),
    matchState({ status: "finished", kickoffAt: ago(5), hold: "none" }, NOW),
    matchState({ status: "scheduled", kickoffAt: ago(5), hold: "postponed" }, NOW),
  ].join();
  add("Partite: stato dall'orario, dall'esito e dal rinvio", states === "upcoming,live,played,finished,postponed", states);

  const game = (hours: number, status = "scheduled", loaded = false, hold: MatchHold = "none") => ({ status, kickoffAt: ago(hours), hold, votes: loaded ? "official" as const : "none" as const });
  const counts = (homeVotes: number, awayVotes: number, homeProvisional = 0, awayProvisional = 0) => ({ homeVotes, awayVotes, homeProvisional, awayProvisional });
  const kinds = [voteState(counts(16, 15, 16, 15)), voteState(counts(16, 4)), voteState(counts(0, 0, 14, 0)), voteState(counts(0, 0)), voteState(undefined)].join();
  add("Voti di una partita: ufficiali, incompleti, provvisori, assenti", kinds === "official,partial,provisional,none,none", kinds);
  const labels = [matchBadge("played", "official"), matchBadge("live", "provisional"), matchBadge("played", "none"), matchBadge("postponed", "official")].map((badge) => badge.label).join("|");
  add("Etichetta della partita: rinvio, poi voti, poi orario", labels === "Voti caricati ✓|Voti provvisori|Giocata, senza voti|Rinviata", labels);
  const advice = (status: string, deadline: string, matches: ReturnType<typeof game>[]) => {
    const step = nextStep({ week: { status, deadlineAt: deadline }, matches, now: NOW });
    return `${step.tone}:${step.action ?? "-"}:${step.title}`;
  };
  const wanted = (name: string, got: string, start: string) => add(name, got.startsWith(start), got);
  add(
    "Voti ufficiali: le 08:00 di Roma del giorno dopo",
    new Date(officialVotesFrom(["2026-11-27T19:45:00.000Z", "2026-11-30T19:45:00.000Z"])).toISOString() === "2026-12-01T07:00:00.000Z",
  );
  wanted("Adesso: formazioni aperte", advice("open", ahead(5), [game(-6)]), "calm:lineups:Formazioni aperte");
  wanted("Adesso: partite da giocare, niente da fare", advice("locked", ago(20), [game(15), game(-20)]), "calm:-:Non devi fare niente");
  wanted("Adesso: giocate ma prima delle 08:00 si aspetta", advice("locked", ago(20), [game(5, "locked")]), "calm:-:Aspetta i voti ufficiali");
  wanted("Adesso: voti mancanti dopo il turno", advice("locked", ago(60), [game(40, "finished", true), game(40, "locked")]), "bad:votes:Mancano i voti di 1 partita");
  wanted("Adesso: tutto letto, si calcola", advice("locked", ago(60), [game(40, "finished", true), game(40, "scheduled", false, "postponed")]), "warn:calculate:Pronta da calcolare");
  wanted("Adesso: voti da file ma partite aperte", advice("locked", ago(60), [game(40, "locked", true)]), "warn:votes:Voti caricati, partite da chiudere");
  wanted("Adesso: calcolata", advice("scored", ago(60), [game(40, "finished", true)]), "ok:-:Giornata calcolata");
  wanted("Adesso: calcolata, la sospesa non si aspetta", advice("scored", ago(60), [game(40, "finished", true), game(40, "scheduled", false, "suspended")]), "ok:-:Giornata calcolata");
  wanted("Adesso: tutte rinviate", advice("locked", ago(60), [game(40, "scheduled", false, "postponed")]), "warn:-:Tutte le partite sono rinviate");
  wanted("Adesso: calendario vuoto", advice("open", ahead(5), []), "warn:-:Nessuna partita");

  const turn = (status: string, matches: { status: string; kickoffAt: string }[]) => ({ number: 13, status, deadlineAt: "2026-11-27T19:44:00.000Z", matches });
  const rounds = [{ status: "finished", kickoffAt: "2026-11-27T19:45:00.000Z" }, { status: "scheduled", kickoffAt: "2026-11-30T19:45:00.000Z" }];
  const at = (iso: string) => new Date(iso).getTime();
  const late = (week: ReturnType<typeof turn>, now: string) => overdueWeeks([week], at(now)).join();
  add(
    "Diagnostica: la giornata in corso non è in ritardo",
    late(turn("locked", rounds), "2026-11-29T12:00:00.000Z") === "" && late(turn("locked", rounds), "2026-12-01T08:30:00.000Z") === "",
  );
  add(
    "Diagnostica: non calcolata due ore dopo l'orario previsto è in ritardo",
    late(turn("locked", rounds), "2026-12-01T09:30:00.000Z") === "13" && late(turn("scored", rounds), "2026-12-05T12:00:00.000Z") === "",
  );
  add(
    "Diagnostica: la rinviata non si aspetta",
    late(turn("locked", [rounds[0], { status: "postponed", kickoffAt: "2026-12-20T19:45:00.000Z" }]), "2026-11-28T12:00:00.000Z") === "13",
  );

  add("Barra: cinque voci", ADMIN_TABS.map((tab) => tab.label).join() === "Dashboard,Giochi,Utenti,Messaggi,Altro");
  add(
    "Barra: ogni pagina accende la sua voce",
    ["/admin", "/admin/import-voti", "/admin/notifiche", "/admin/leghe/abc", "/admin/last-man-standing/abc", "/admin/ambassador", "/admin/calciatori", "/admin/laboratorio/brand"].map(activeAdminTab).join() === "/admin,/admin/giochi,/admin/notifiche,/admin/giochi,/admin/giochi,/admin/utenti,/admin/menu,/admin/menu",
  );
  const sections = ADMIN_GROUPS.flatMap((group) => group.sections.map((section) => section.href));
  add("Menu: nessuna sezione ripetuta", new Set(sections).size === sections.length, sections.join());
  const path = (patch: Partial<SurvivorPath>): SurvivorPath => ({ alive: true, excluded: false, unclaimed: false, missed: false, paid: true, referral: false, rebuys: [], options: ["a"], pickClubId: "a", ...patch });
  const view = (paths: SurvivorPath[], closed = false) => ({ tournament: { status: "open" }, started: true, turn: { number: 2, closed, deadlineAt: NOW + 5 * HOUR }, verdict: "playing", players: paths.map((item) => ({ paths: [item] })) });
  add("Quote: quota e rientri non pagati; gli esclusi e le vite da referral senza quota non contano", [path({ paid: false }), path({ rebuys: [{ paid: false }, { paid: true }] }), path({ paid: false, referral: true }), path({ paid: false, excluded: true })].map(pathDue).join() === "1,1,0,0");
  const serie = survivorSummary("survivor", [view([path({ paid: false, pickClubId: null }), path({ alive: false, options: [], pickClubId: null })])], NOW);
  add("Survivor: numeri e cose da fare", serie.tiles.map((tile) => tile.value).join() === "2,1,1,1" && serie.todos.map((todo) => todo.id).join() === "survivor-picks,survivor-due" && serie.status === "Turno 2", JSON.stringify(serie));
  const premier = survivorSummary("lms", [view([path({})], true)], NOW);
  add("Last Man Standing: conti separati e collegamenti suoi", premier.todos.length === 0 && premier.tiles[0].value === 1 && survivorSummary("lms", [], NOW).status === "Nessun torneo aperto", JSON.stringify(premier));
  const toSettle = playerSurvivorSummary([{ turn: { number: 3, closed: true, deadline: NOW - HOUR }, entries: [{ alive: true, picked: 3 }] }], NOW);
  add("Player Survivor: turno chiuso da calcolare", toSettle.todos.map((todo) => todo.id).join() === "ps-settle");
  add(
    "Pronostico: si ricorda solo se è già partito e c'è una partita da proporre",
    pronosticoTodo("lms", [{ closesAt: NOW - HOUR }], 3, NOW)?.href === "/admin/pronostico?gioco=lms"
      && pronosticoTodo("lms", [], 3, NOW) === null
      && pronosticoTodo("lms", [{ closesAt: NOW + HOUR }], 3, NOW) === null
      && pronosticoTodo("lms", [{ closesAt: NOW - HOUR }], 0, NOW) === null,
  );
  const joined = gamePeople("survivor", [{ user: "a", at: ago(2) }, { user: "a", at: ago(400) }, { user: "b", at: ago(1) }, { user: "t", at: ago(1) }], ["b", "b", "z"], new Set(["a", "b"]), NOW);
  add("Persone di un gioco: una volta ciascuna, dal primo ingresso, senza account di prova", joined.joined === 2 && joined.active === 1 && joined.newThisWeek === 1, JSON.stringify(joined));
  add(
    "Passaggio gioco-admin: si resta sullo stesso gioco",
    ["/", "/leghe/abc", "/survivor", "/last-man-standing/faq", "/player-survivor", "/account", "/giochi"].map(adminDestination).join()
      === "/admin/fantaventi,/admin/fantaventi,/admin/survivor,/admin/last-man-standing,/admin/player-survivor,/admin,/admin",
  );
  add(
    "Ritorno al gioco: dalla pagina admin di un gioco a quel gioco, nel punto in cui si era",
    playerDestination("/admin/survivor/abc", null, "/survivor/giornate").path === "/survivor/giornate"
      && playerDestination("/admin/last-man-standing", null, "/survivor").path === "/last-man-standing"
      && playerDestination("/admin/leghe/x", null, "/survivor").path === "/"
      && playerDestination("/admin", "lms", null).path === "/last-man-standing"
      && playerDestination("/admin", null, "/survivor?torneo=1").path === "/survivor?torneo=1"
      && playerDestination("/admin/calciatori", null, "//altro.sito").path === "/"
      && playerDestination("/admin/fantaventi", null, null).game === "fantaventi",
  );
  add(
    "Cambiando gioco si resta nella stessa scheda",
    gameSectionHref("lms", gameSection("/admin/survivor/abc", "turno")) === "/admin/last-man-standing?scheda=turno"
      && gameSectionHref("survivor", gameSection("/admin/leghe", null)) === "/admin/survivor?scheda=iscritti"
      && gameSectionHref("fantaventi", gameSection("/admin/player-survivor", "impostazioni")) === "/admin/fantaventi/impostazioni"
      && gameSectionHref("fantaventi", gameSection("/admin/survivor", "turno")) === "/admin/giornata"
      && gameSectionHref("survivor", gameSection("/admin/fantaventi", "sbagliata")) === "/admin/survivor",
  );
  const told = [auditText("league.code", { from: "AAA", to: "BBB" }), auditText("league.expel", { fantasyTeamId: "x" }), auditText("boh", {})].join("|");
  add("Registro: nomi chiari, anche per le righe senza dettagli", told === "Codice invito: AAA → BBB|Espulsione di un utente|Altra azione", told);
  const areas = ["league.points", "user.role", "sandbox.seed", "live.force", "votes.manual"].map(auditArea).join();
  add("Registro: ogni azione ha il suo gruppo", areas === "leagues,users,tests,matchday,matchday", areas);
  const games = ["survivor.path.paid", "games.pay", "pronostico.create", "message.send"].map(auditArea).join();
  add("Registro: giochi e messaggi hanno il loro gruppo", games === "games,games,games,messages", games);
  const money = [
    auditText("survivor.path.paid", { paid: true }),
    auditText("survivor.path.paid", { paid: false }),
    auditText("survivor.path.excluded", { excluded: true }),
    auditText("survivor.path.rebuy", { turn: 1 }),
    auditText("message.send", { title: "Ciao" }),
    auditText("games.visibility", { hidden: true }),
  ].join("|");
  add(
    "Registro: pagamenti, rientri e messaggi hanno un nome chiaro",
    money === "Segnato «Pagato»|Tolto il «Pagato»|Percorso escluso|Rientro concesso|Messaggio inviato: «Ciao»|Gioco mostrato o nascosto agli utenti",
    money,
  );

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { passed: cases.length - failures.length, total: cases.length, failures, cases };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runAdminDashboardChecks();
  for (const failure of result.failures) console.log(`- ${failure}`);
  console.log(`Dashboard admin: ${result.passed}/${result.total}`);
  if (result.failures.length > 0) process.exit(1);
}
