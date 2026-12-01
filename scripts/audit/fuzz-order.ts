// Controllo incrociato 3: il totale cambia se le stesse righe di formazione arrivano in un altro ordine?
import { scoreLineup, type LineupSlotInput, type PlayerStat } from "../../lib/engine/calculator";
import { applyLeagueRules, DEFAULT_LEAGUE_RULES } from "../../lib/league-rules";
import { SEASON_DEFINITION } from "./fuzz-engine";
import type { Role } from "./oracle";

let state = 987654321;
const next = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
const int = (n: number) => Math.floor(next() * n);
const shuffle = <T,>(l: T[]) => { const c = [...l]; for (let i = c.length - 1; i > 0; i -= 1) { const j = int(i + 1); [c[i], c[j]] = [c[j], c[i]]; } return c; };
const SHAPES: [number, number, number][] = [[3, 4, 3], [3, 5, 2], [4, 3, 3], [4, 4, 2], [4, 5, 1], [5, 3, 2], [5, 4, 1]];
const def = applyLeagueRules(SEASON_DEFINITION, DEFAULT_LEAGUE_RULES);
let diffs = 0; let runs = 0; const samples: string[] = [];
for (let i = 0; i < 60000; i += 1) {
  const roster: { id: string; role: Role }[] = [];
  const shape = { GK: 2, DEF: 6, MID: 7, FWD: 5 } as Record<Role, number>;
  for (const role of ["GK", "DEF", "MID", "FWD"] as Role[]) for (let k = 0; k < shape[role]; k += 1) roster.push({ id: `${role}${k}`, role });
  const [d, m, f] = SHAPES[int(7)];
  const pick = (role: Role, n: number) => shuffle(roster.filter((p) => p.role === role)).slice(0, n);
  const starters = [...pick("GK", 1), ...pick("DEF", d), ...pick("MID", m), ...pick("FWD", f)];
  const sid = new Set(starters.map((p) => p.id));
  const bench = shuffle(roster.filter((p) => !sid.has(p.id)));
  const stats = new Map<string, PlayerStat>();
  for (const p of roster) {
    const r = next();
    stats.set(p.id, { playerId: p.id, role: p.role, voto: r < 0.3 ? null : 4.5 + int(10) * 0.5, goals: next() < 0.1 ? 1 : 0, yellowCards: next() < 0.2 ? 1 : 0, goalsConceded: p.role === "GK" ? int(3) : 0 });
  }
  const cap = starters[1 + int(10)];
  const slots: LineupSlotInput[] = [
    ...starters.map((p) => ({ playerId: p.id, role: p.role, isCaptain: p.id === cap.id, isVice: p.id === starters[2].id && p.id !== cap.id, benchOrder: undefined as number | undefined })),
    ...bench.map((p, k) => ({ playerId: p.id, role: p.role, isCaptain: false, isVice: false, benchOrder: k + 1 })),
  ];
  const sorted = [...slots].sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
  const a = scoreLineup("t", slots, stats, def).total;
  const b = scoreLineup("t", sorted, stats, def).total;
  const c = scoreLineup("t", shuffle(slots), stats, def).total;
  runs += 1;
  if (a !== b || a !== c) { diffs += 1; if (samples.length < 3) samples.push(`ordine formazione ${a} · ordine per id ${b} · ordine casuale ${c}`); }
}
console.log(`Formazioni provate: ${runs} · totale che cambia con l'ordine delle righe: ${diffs}`);
for (const s of samples) console.log("  ", s);
