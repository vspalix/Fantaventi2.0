// Controllo incrociato 5: scontri diretti. Calendario all'italiana e soglie gol, provati con regole scritte qui.
import { fantapuntiToGoals, headToHeadPairings, headToHeadPoints, DEFAULT_GOAL_BANDS } from "../../lib/league-rules";
import { newH2hCalendar } from "../../lib/h2h";

const problems: string[] = [];
let checks = 0;
const need = (ok: boolean, text: string) => { checks += 1; if (!ok) problems.push(text); };

// 1) Calendario: per N squadre, in un giro ogni coppia si incontra una volta sola, ogni squadra una volta a giornata.
for (const n of [2, 3, 4, 5, 6, 7, 8, 10, 11, 20]) {
  const teams = Array.from({ length: n }, (_, i) => `t${String(i).padStart(2, "0")}`);
  const rounds = n % 2 === 0 ? n - 1 : n;
  const met = new Map<string, number>();
  const byes = new Map<string, number>();
  for (let day = 1; day <= rounds; day += 1) {
    const { pairs, alone } = headToHeadPairings(teams, day, newH2hCalendar());
    const seen = new Set<string>();
    for (const pair of pairs) {
      for (const id of [pair.home, pair.away]) { need(!seen.has(id), `N=${n} g${day}: ${id} gioca due volte`); seen.add(id); }
      need(pair.home !== pair.away, `N=${n} g${day}: squadra contro se stessa`);
      const key = [pair.home, pair.away].sort().join("-");
      met.set(key, (met.get(key) ?? 0) + 1);
    }
    for (const id of alone) { need(!seen.has(id), `N=${n} g${day}: ${id} è a riposo ma gioca`); seen.add(id); byes.set(id, (byes.get(id) ?? 0) + 1); }
    need(seen.size === n, `N=${n} g${day}: ${seen.size} squadre impegnate su ${n}`);
    need(alone.length === n % 2, `N=${n} g${day}: ${alone.length} a riposo (attese ${n % 2})`);
  }
  const allPairs = (n * (n - 1)) / 2;
  need(met.size === allPairs, `N=${n}: ${met.size} coppie diverse su ${allPairs}`);
  need([...met.values()].every((v) => v === 1), `N=${n}: una coppia si incontra più di una volta nel primo giro`);
  if (n % 2 === 1) need(teams.every((t) => byes.get(t) === 1), `N=${n}: i riposi non sono uno a testa`);
}

// 2) Soglie gol (66→1, 72→2 … 96→6), sui confini.
const expectedGoals = (p: number) => (p >= 96 ? 6 : p >= 90 ? 5 : p >= 84 ? 4 : p >= 78 ? 3 : p >= 72 ? 2 : p >= 66 ? 1 : 0);
for (const p of [0, 40, 65, 65.5, 65.99, 66, 66.5, 71.5, 71.99, 72, 77.5, 78, 83.5, 84, 89.5, 90, 95.5, 96, 100, 130, -3]) {
  need(fantapuntiToGoals(p, DEFAULT_GOAL_BANDS) === expectedGoals(p), `soglie: ${p} fantapunti → ${fantapuntiToGoals(p, DEFAULT_GOAL_BANDS)} gol, attesi ${expectedGoals(p)}`);
}

// 3) 3/1/0 sulle soglie: 71,5 e 66 sono entrambi 1 gol → pareggio; 72 batte 71,5.
const teams = ["a", "b", "c", "d"];
const calendar = newH2hCalendar();
const day = 1;
const { pairs } = headToHeadPairings(teams, day, calendar);
const [first, second] = pairs;
const scores = new Map<string, number>([[first.home, 71.5], [first.away, 66], [second.home, 72], [second.away, 71.5]]);
const awarded = headToHeadPoints(teams, day, scores, DEFAULT_GOAL_BANDS, calendar);
need(awarded.get(first.home) === 1 && awarded.get(first.away) === 1, `71,5 vs 66 (1 gol a 1 gol) dovrebbe essere pareggio: ${awarded.get(first.home)}-${awarded.get(first.away)}`);
need(awarded.get(second.home) === 3 && awarded.get(second.away) === 0, `72 vs 71,5 (2 gol a 1) dovrebbe essere 3-0: ${awarded.get(second.home)}-${awarded.get(second.away)}`);
// Senza soglie: contano i fantapunti, 67,5 contro 66,5 non è pareggio.
const raw = headToHeadPoints(teams, day, new Map([[first.home, 67.5], [first.away, 66.5], [second.home, 70], [second.away, 70]]), [], calendar);
need(raw.get(first.home) === 3 && raw.get(first.away) === 0 && raw.get(second.home) === 1 && raw.get(second.away) === 1, "senza soglie: 67,5-66,5 deve essere 3-0 e 70-70 un pareggio");
// Il totale dei punti assegnati: in ogni scontro 3 o 2 (3+0 o 1+1).
for (const pair of pairs) {
  const sum = (awarded.get(pair.home) ?? 0) + (awarded.get(pair.away) ?? 0);
  need(sum === 3 || sum === 2, `scontro ${pair.home}-${pair.away}: somma punti ${sum}`);
}
console.log(`Scontri diretti: ${checks} controlli, ${problems.length} problemi`);
for (const p of problems.slice(0, 20)) console.log("  -", p);
