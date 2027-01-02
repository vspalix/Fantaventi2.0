// Gioco bonus: esito dal risultato, chiusura con la scelta della squadra ed eliminazione di chi sbaglia o salta.
import { pathToFileURL } from "node:url";
import { choiceLabel, closingOf, isOpen, onlyMembers, outcomeOf, shouldOffer, standingOf, takesPart, tallyOf, tallyVisible, viewFor, type PronosticoItem } from "../lib/pronostico";

export function runPronosticoChecks() {
  const cases: { name: string; pass: boolean }[] = [];
  const add = (name: string, pass: boolean) => cases.push({ name, pass });

  add("1 X 2 dal risultato", [outcomeOf("1x2", null, 2, 0), outcomeOf("1x2", null, 1, 1), outcomeOf("1x2", null, 0, 3)].join() === "1,X,2");
  add("Gol solo se segnano tutte e due", outcomeOf("gol", null, 1, 1) === "gol" && outcomeOf("gol", null, 3, 0) === "nogol" && outcomeOf("gol", null, 0, 0) === "nogol");
  add("Over e Under 2,5", outcomeOf("ou", 2.5, 2, 1) === "over" && outcomeOf("ou", 2.5, 1, 1) === "under");
  add("Over / Under dice la soglia", choiceLabel("ou", 3.5, "over") === "Over 3,5");
  add("Si risponde prima della chiusura", isOpen({ closesAt: 100, outcome: null, voided: false }, 99));
  add("Alla chiusura non si risponde più", !isOpen({ closesAt: 100, outcome: null, voided: false }, 100));
  add("Una partita rinviata è chiusa", !isOpen({ closesAt: 100, outcome: null, voided: true }, 1));

  add("Si chiude con la scelta della squadra", closingOf(150, 10, [100, 200]) === 100);
  add("La partita spostata più avanti non riapre il bonus", closingOf(250, 10, [100, 200]) === 100);
  add("A partita iniziata non si risponde", closingOf(90, 10, [100, 200]) === 90);
  add("Pubblicato dopo una chiusura, vale la successiva", closingOf(250, 110, [100, 200]) === 200);
  add("Senza torneo aperto vale il calcio d'inizio", closingOf(150, 10, []) === 150);

  const item = (id: string, outcome: string | null, voided = false, edition = 1): PronosticoItem =>
    ({ id, competition: "serie-a", edition, home: "A", away: "B", market: "1x2", line: null, closesAt: 100, outcome, voided });
  const answers = (...list: [string, string][]) => new Map(list);

  const passed = viewFor([item("a", "1"), item("b", null)], answers(["a", "1"]), 1);
  add("Chi indovina vede il pronostico successivo", passed?.id === "b" && passed.open && passed.right === 1 && !passed.eliminated);
  const out = viewFor([item("a", "1"), item("b", null)], answers(["a", "2"]), 1);
  add("Chi sbaglia è eliminato e non risponde più", out?.eliminated?.id === "a" && !out.open);
  const skipped = viewFor([item("a", "1"), item("b", null), item("c", null)], answers(["a", "1"]), 100);
  add("Chi salta un pronostico chiuso è eliminato", skipped?.eliminated?.id === "b" && skipped.eliminated.mine === null);
  add("Finché è aperto non si è fuori", !viewFor([item("a", "1"), item("b", null)], answers(["a", "1"]), 99)?.eliminated);
  const late = viewFor([item("a", "1"), item("b", null)], answers(), 99);
  add("Chi arriva a gioco iniziato aspetta il prossimo", late?.late === true && !late.open);
  add("Alla prima partita entrano tutti", viewFor([item("a", null)], answers(), 99)?.open === true);
  const table = standingOf([item("a", "1"), item("b", null)], [answers(["a", "1"]), answers(["a", "2"]), answers()], 99);
  add("Si contano solo i vivi", table.players === 2 && table.alive === 1);
  add("Si conta chi ha detto cosa", JSON.stringify(tallyOf("a", [answers(["a", "1"]), answers(["a", "1"]), answers(["a", "X"]), answers()])) === JSON.stringify({ "1": 2, X: 1 }));
  add("Le risposte degli altri si vedono solo dalla chiusura", !tallyVisible({ closesAt: 100, outcome: null, voided: false }, 99) && tallyVisible({ closesAt: 100, outcome: null, voided: false }, 100));
  const again = viewFor([item("a", "1"), item("b", null, false, 2)], answers(["a", "2"]), 1);
  add("Con un nuovo gioco bonus tornano tutti", again?.open === true && !again.eliminated && again.right === 0);
  add("La partita rinviata non elimina", !viewFor([item("a", "1", true)], answers(["a", "2"]), 1)?.eliminated);
  add("Senza pronostici non compare niente", viewFor([], answers(), 1) === null);

  const badge = (items: PronosticoItem[], mine: Map<string, string>, now: number) => viewFor(items, mine, now)?.playing;
  add("«Sei in gioco» solo dopo aver risposto", badge([item("a", null)], answers(), 1) === false && badge([item("a", null)], answers(["a", "1"]), 1) === true);
  add("«Sei in gioco» resta alla partita dopo", badge([item("a", "1"), item("b", null)], answers(["a", "1"]), 1) === true);
  add("Chi è eliminato o arriva tardi non è in gioco", badge([item("a", "1"), item("b", null)], answers(["a", "2"]), 1) === false && badge([item("a", "1"), item("b", null)], answers(), 1) === false);
  add("Con un nuovo gioco bonus si rientra rispondendo", badge([item("a", "1"), item("b", null, false, 2)], answers(["a", "1"]), 1) === false);

  const offer = (items: PronosticoItem[], mine: Map<string, string>, now: number) => shouldOffer(viewFor(items, mine, now), now);
  add("Il bonus si propone a chi può rispondere e non l'ha fatto", offer([item("a", null)], answers(), 1) && offer([item("a", "1"), item("b", null)], answers(["a", "1"]), 1));
  add("Non si propone a chi ha già risposto", !offer([item("a", null)], answers(["a", "1"]), 1));
  add("Non si propone a chi è eliminato o è arrivato tardi", !offer([item("a", "1"), item("b", null)], answers(["a", "2"]), 1) && !offer([item("a", "1"), item("b", null)], answers(), 1));
  add("Non si propone a bonus chiuso o assente", !offer([item("a", null)], answers(), 100) && !shouldOffer(null, 1));

  const path = (claimed: boolean, excluded = false) => ({ claimed_at: claimed ? "2027-01-02" : null, excluded_at: excluded ? "2027-01-02" : null });
  add("Gioca chi ha premuto «Ho pagato» per almeno un percorso", takesPart([path(true)]) && takesPart([path(false), path(true)]));
  add("Chi non è iscritto, non ha pagato o è escluso non gioca", !takesPart([]) && !takesPart([path(false)]) && !takesPart([path(true, true)]));
  const voters = new Map([["pagato", answers(["a", "1"])], ["non-pagato", answers(["a", "1"])]]);
  const counted = standingOf([item("a", null)], onlyMembers(voters, new Set(["pagato", "senza-risposta"])).values(), 1);
  add("Nei conteggi entra solo chi può giocare", counted.players === 1 && counted.alive === 1);

  const failures = cases.filter((one) => !one.pass).map((one) => one.name);
  return { passed: cases.length - failures.length, total: cases.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runPronosticoChecks();
  for (const failure of result.failures) console.log(`- ${failure}`);
  console.log(`Gioco bonus: ${result.passed}/${result.total}`);
  if (result.failures.length > 0) process.exit(1);
}
