// Regole di FantaSurvivor e scelta del gioco all'ingresso. Dati inventati, niente database.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gameLanding } from "../lib/game-choice";
import { untilText } from "../lib/survivor/when";
import { finishedScores, readScores } from "../lib/server/provisional-votes";
import {
  beforeStart,
  clubChoices,
  nextPaidSlot,
  pickOutcome,
  pickProblem,
  rebuyProblem,
  referralUnlocks,
  survivesTurn,
  tournamentVerdict,
  turnDeadline,
  type StandingPath,
  type SurvivorMatch,
} from "../lib/survivor/rules";

type Case = { name: string; pass: boolean; detail: string };

const CLUBS = Array.from({ length: 20 }, (_, index) => `c${index + 1}`);

function match(home: string, away: string, score: [number, number] | null, held = false): SurvivorMatch {
  return {
    homeClubId: home,
    awayClubId: away,
    homeGoals: score?.[0] ?? null,
    awayGoals: score?.[1] ?? null,
    finished: score !== null,
    held,
  };
}

function path_(id: string, userId: string, extra: Partial<StandingPath> = {}): StandingPath {
  return { pathId: id, userId, alive: true, excluded: false, eliminatedTurn: null, canRebuy: false, ...extra };
}

const out = (id: string, userId: string, turn: number, canRebuy = false) =>
  path_(id, userId, { alive: false, eliminatedTurn: turn, canRebuy });

export function runSurvivorChecks() {
  const cases: Case[] = [];
  const same = (name: string, got: unknown, want: unknown) => cases.push({
    name,
    pass: JSON.stringify(got) === JSON.stringify(want),
    detail: JSON.stringify(got),
  });

  same("Chiusura: prima partita, senza le rinviate", turnDeadline([
    { kickoffAt: 100, held: true }, { kickoffAt: 300, held: false }, { kickoffAt: 200, held: false },
  ]), 200);
  same("Chiusura: nessuna partita", turnDeadline([]), null);

  same("Squadre usate: non tornano", clubChoices(CLUBS, ["c1", "c2"]).available.length, 18);
  same("Dopo 20 squadre si ricomincia", clubChoices(CLUBS, CLUBS), { cycle: 1, available: CLUBS });
  same("Secondo giro: vale solo ciò che è usato nel giro", clubChoices(CLUBS, [...CLUBS, "c5"]).available.includes("c1"), true);

  const matches = [match("c1", "c2", null), match("c3", "c4", null, true)];
  const base = { pathAlive: true, excluded: false, now: 10, deadline: 20, allClubIds: CLUBS, used: [] as string[], matches };
  same("Scelta valida", pickProblem({ ...base, clubId: "c1" }), null);
  same("Scelta alla chiusura: rifiutata", pickProblem({ ...base, clubId: "c1", now: 20 }) !== null, true);
  same("Squadra già usata: rifiutata", pickProblem({ ...base, clubId: "c1", used: ["c1"] }) !== null, true);
  same("Partita già rinviata: rifiutata", pickProblem({ ...base, clubId: "c3" }) !== null, true);
  same("Squadra che non gioca: rifiutata", pickProblem({ ...base, clubId: "c9" }) !== null, true);
  same("Percorso eliminato: rifiutato", pickProblem({ ...base, clubId: "c1", pathAlive: false }) !== null, true);
  same("Percorso escluso: rifiutato", pickProblem({ ...base, clubId: "c1", excluded: true }) !== null, true);

  same("Vittoria in casa", pickOutcome("c1", [match("c1", "c2", [2, 1])]), "won");
  same("Vittoria fuori", pickOutcome("c2", [match("c1", "c2", [0, 1])]), "won");
  same("Il pareggio non basta", pickOutcome("c1", [match("c1", "c2", [1, 1])]), "lost");
  same("Partita non finita", pickOutcome("c1", [match("c1", "c2", null)]), "pending");
  same("Rinviata dopo la scelta: si passa", survivesTurn(pickOutcome("c1", [match("c1", "c2", null, true)])), true);
  same("Scelta dimenticata: eliminato", survivesTurn(null), false);

  const rebuy = { pathAlive: false, excluded: false, pastRebuys: [] as number[], nextDeadline: 100, now: 10 };
  for (const turn of [1, 2, 3, 4]) {
    same(`Rebuy al turno ${turn}: libero anche dopo altri`, rebuyProblem({ ...rebuy, eliminatedTurn: turn, pastRebuys: [1, 2, 3].filter((past) => past < turn) }), null);
  }
  same("Turno 5 dopo quattro rebuy liberi: si può", rebuyProblem({ ...rebuy, eliminatedTurn: 5, pastRebuys: [1, 2, 3, 4] }), null);
  same("Turno 7, primo rebuy dopo i liberi: si può", rebuyProblem({ ...rebuy, eliminatedTurn: 7 }), null);
  same("Secondo rebuy tra 5 e 7: no", rebuyProblem({ ...rebuy, eliminatedTurn: 7, pastRebuys: [5] }) !== null, true);
  same("Turno 8: mai più", rebuyProblem({ ...rebuy, eliminatedTurn: 8 }) !== null, true);
  same("Rebuy dopo la chiusura successiva: no", rebuyProblem({ ...rebuy, eliminatedTurn: 2, now: 100 }) !== null, true);
  same("Rebuy di un percorso vivo: no", rebuyProblem({ ...rebuy, eliminatedTurn: null, pathAlive: true }) !== null, true);
  same("Rebuy di un percorso escluso: no", rebuyProblem({ ...rebuy, eliminatedTurn: 2, excluded: true }) !== null, true);

  same("Primo percorso a pagamento", nextPaidSlot([]), 1);
  same("Secondo percorso a pagamento, col regalo già presente", nextPaidSlot([1, 3]), 2);
  same("Nessun terzo percorso a pagamento", nextPaidSlot([1, 2]), null);
  same("Prima dell'inizio", beforeStart(10, 20), true);
  same("A torneo iniziato", beforeStart(20, 20), false);

  const invite = { inviterUserId: "a", inviteeUserId: "b", inviteeEnteredAt: 10 as number | null, firstDeadline: 20, inviterSlots: [1] };
  same("Referral: l'amico entra prima dell'inizio", referralUnlocks(invite), true);
  same("Referral: registrato ma non entrato", referralUnlocks({ ...invite, inviteeEnteredAt: null }), false);
  same("Referral: entrato a torneo iniziato", referralUnlocks({ ...invite, inviteeEnteredAt: 20 }), false);
  same("Referral: percorso regalo già avuto", referralUnlocks({ ...invite, inviterSlots: [1, 3] }), false);
  same("Referral: nessuno invita se stesso", referralUnlocks({ ...invite, inviteeUserId: "a" }), false);

  same("Due giocatori vivi: si continua", tournamentVerdict([path_("1", "a"), path_("2", "b")], false), { state: "running" });
  same("Un solo vivo ma c'è chi può rientrare: si aspetta", tournamentVerdict([path_("1", "a"), out("2", "b", 2, true)], false), { state: "waiting_rebuys" });
  same("Un solo vivo: vince", tournamentVerdict([path_("1", "a"), out("2", "b", 8)], false), { state: "winner", pathIds: ["1"] });
  same("Vivi solo i percorsi di una persona: vince", tournamentVerdict([path_("1", "a"), path_("2", "a"), out("3", "b", 9)], false), { state: "winner", pathIds: ["1", "2"] });
  same("Tutti caduti insieme: si divide solo tra gli ultimi", tournamentVerdict([out("1", "a", 9), out("2", "b", 9), out("3", "c", 4)], false), { state: "split", pathIds: ["1", "2"] });
  same("Tutti caduti ma si può rientrare: si aspetta", tournamentVerdict([out("1", "a", 3, true), out("2", "b", 3, true)], false), { state: "waiting_rebuys" });
  same("L'escluso non conta", tournamentVerdict([path_("1", "a"), path_("2", "b", { excluded: true })], false), { state: "winner", pathIds: ["1"] });
  same("Finiti i turni con due vivi: decide l'admin", tournamentVerdict([path_("1", "a"), path_("2", "b")], true), { state: "out_of_turns", pathIds: ["1", "2"] });

  const listed = [{ id: "m1", home: "inter", away: "milan" }, { id: "m2", home: "roma", away: "como" }];
  const page = [
    { homeSlug: "inter", awaySlug: "milan", homeGoals: 2, awayGoals: 0, status: 4 },
    { homeSlug: "roma", awaySlug: "como", homeGoals: 1, awayGoals: 0, status: 2 },
  ];
  same("Gol provvisori: solo a partita finita", finishedScores(listed, page, 4), { m1: [2, 0] });
  same("Gol provvisori salvati e riletti", readScores(JSON.stringify({ votes: [], scores: { m1: [2, 0], m2: [1] } })), { m1: [2, 0] });
  same("Lettura vecchia senza gol", [readScores(JSON.stringify({ votes: [] })), readScores("non è json")], [{}, {}]);

  const close = Date.UTC(2026, 11, 11, 19, 44);
  same("Si cambia fino a: oggi", untilText(close, Date.UTC(2026, 11, 11, 8)), "alle 20:44 di oggi");
  same("Si cambia fino a: domani, contando i giorni italiani", untilText(close, Date.UTC(2026, 11, 9, 23, 30)), "alle 20:44 di domani");
  same("Si cambia fino a: il nome del giorno", untilText(close, Date.UTC(2026, 11, 7, 8)), "alle 20:44 di venerdì");
  same("Si cambia fino a: oltre sei giorni c'è la data", untilText(close, Date.UTC(2026, 11, 1, 8)), "alle 20:44 di venerdì 11 dicembre");

  same("Prima volta: si sceglie", gameLanding(undefined), "chooser");
  same("Scelto Survivor: si resta lì", gameLanding("survivor"), "survivor");
  same("Scelto FantaVenti: si resta lì", gameLanding("fantaventi"), "fantaventi");
  same("Valore sconosciuto: si risceglie", gameLanding("altro"), "chooser");

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { total: cases.length, passed: cases.length - failures.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = runSurvivorChecks();
  console.log(`FantaSurvivor: ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  if (result.failures.length > 0) process.exit(1);
}
