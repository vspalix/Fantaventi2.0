// La Dashboard admin: quali problemi segnala e come conta le persone. Solo calcoli, con dati inventati.
import { pathToFileURL } from "node:url";
import { activeAdminTab, ADMIN_GROUPS, ADMIN_TABS } from "../lib/admin-area";
import { auditArea, auditText } from "../lib/admin-audit-labels";
import { findProblems, matchProgress, summarizePeople, type DashboardRead, type ProblemInput } from "../lib/admin-dashboard";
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
  add("Nuovi della settimana e per settimana", people.newThisWeek === 1 && people.weekly.join() === "0,0,0,0,0,0,1,1", people.weekly.join());
  add("Ogni persona conta una volta", people.playing === 1 && people.withPush === 2 && people.withoutLeague === 1, JSON.stringify(people));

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

  add("Barra: cinque voci", ADMIN_TABS.map((tab) => tab.label).join() === "Dashboard,Giornata,Utenti,Messaggi,Menu");
  add(
    "Barra: ogni pagina accende la sua voce",
    activeAdminTab("/admin") === "/admin" && activeAdminTab("/admin/import-voti") === "/admin/giornata" && activeAdminTab("/admin/notifiche") === "/admin/notifiche" && activeAdminTab("/admin/leghe") === "/admin/menu",
  );
  const sections = ADMIN_GROUPS.flatMap((group) => group.sections.map((section) => section.href));
  add("Menu: nessuna sezione ripetuta", new Set(sections).size === sections.length, sections.join());
  const told = [auditText("league.code", { from: "AAA", to: "BBB" }), auditText("league.expel", { fantasyTeamId: "x" }), auditText("boh", {})].join("|");
  add("Registro: nomi chiari, anche per le righe senza dettagli", told === "Codice invito: AAA → BBB|Espulsione di un utente|Altra azione", told);
  const areas = ["league.points", "user.role", "sandbox.seed", "live.force", "votes.manual"].map(auditArea).join();
  add("Registro: ogni azione ha il suo gruppo", areas === "leagues,users,tests,matchday,matchday", areas);

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { passed: cases.length - failures.length, total: cases.length, failures, cases };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runAdminDashboardChecks();
  for (const failure of result.failures) console.log(`- ${failure}`);
  console.log(`Dashboard admin: ${result.passed}/${result.total}`);
  if (result.failures.length > 0) process.exit(1);
}
