// Controllo incrociato 1: il motore (lib/engine/calculator) contro l'oracolo scritto dal regolamento,
// su formazioni casuali e su tutte le varianti di regole di lega. Nessun database.
import { scoreLineup, ScoreEngineError, type LineupSlotInput, type PlayerStat, type RulesetDefinition } from "../../lib/engine/calculator";
import { applyLeagueRules, DEFAULT_LEAGUE_RULES, type LeagueRules } from "../../lib/league-rules";
import { oracle, type ORules, type OSlot, type OStat, type Role } from "./oracle";

/** Il regolamento di stagione salvato nel database (supabase/migrations/20261126000000_partenza.sql). */
export const SEASON_DEFINITION = {
  fair_play: { cards: ["yellow_card"], points: 2.5 },
  bonus_malus: { goal: 3, assist: 1, own_goal: -2, red_card: -1, yellow_card: -0.5, goal_conceded: -1, penalty_saved: 3, penalty_missed: -3 },
  lineup_size: 11,
  captain_modifier: [{ points: -0.5, max_exclusive: 6 }, { eq: 6, points: 0.5 }, { eq: 6.5, points: 1 }, { eq: 7, points: 1.5 }, { points: 2, min_inclusive: 7.5 }],
  defense_modifier: { bands: [{ min: 6.0, points: 1 }, { min: 6.5, points: 3 }, { min: 7.0, points: 6 }], basis: "voto", best_defenders: 3, min_rated_defenders: 4 },
  empty_slot_points: 2.5,
  double_captain_malus: true,
} as unknown as RulesetDefinition;

function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  return {
    next,
    int: (limit: number) => Math.floor(next() * limit),
    chance: (p: number) => next() < p,
    pick: <T,>(list: T[]) => list[Math.floor(next() * list.length)],
    shuffle: <T,>(list: T[]) => {
      const copy = [...list];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

type Variant = { name: string; league: LeagueRules; oracle: ORules };

function variants(): Variant[] {
  const base = DEFAULT_LEAGUE_RULES;
  const o = (patch: Partial<ORules> = {}): ORules => ({
    goal: 3, assist: 1, yellow: -0.5, red: -1, penScored: 3, penMissed: -3, penSaved: 3, ownGoal: -2, conceded: -1,
    cleanSheet: 1, captain: 1, defense: true, fairPlay: 2.5, empty: 2.5, sixPolitical: true, ...patch,
  });
  const list: Variant[] = [
    { name: "lega di default", league: base, oracle: o() },
    { name: "6 politico spento (S.V.)", league: { ...base, postponement: "no_vote" }, oracle: o({ sixPolitical: false }) },
    { name: "capitano ×2", league: { ...base, captainMultiplier: 2 }, oracle: o({ captain: 2 }) },
    { name: "capitano ×1,5", league: { ...base, captainMultiplier: 1.5 }, oracle: o({ captain: 1.5 }) },
    { name: "capitano spento", league: { ...base, captainEnabled: false }, oracle: o({ captain: null }) },
    { name: "difesa spenta", league: { ...base, defenseEnabled: false }, oracle: o({ defense: false }) },
    { name: "imbattibilità spenta", league: { ...base, cleanSheetEnabled: false }, oracle: o({ cleanSheet: null }) },
    { name: "imbattibilità +2", league: { ...base, cleanSheetPoints: 2 }, oracle: o({ cleanSheet: 2 }) },
    {
      name: "bonus personalizzati",
      league: { ...base, bonusMalus: { ...base.bonusMalus, goal: 4, assist: 2, yellow_card: -1, goal_conceded: -0.5 }, bonusEnabled: { ...base.bonusEnabled, own_goal: false } },
      oracle: o({ goal: 4, assist: 2, yellow: -1, conceded: -0.5, ownGoal: 0 }),
    },
  ];
  return list;
}

const ROLES: Role[] = ["GK", "DEF", "MID", "FWD"];
const SHAPES: [number, number, number][] = [[3, 4, 3], [3, 5, 2], [4, 3, 3], [4, 4, 2], [4, 5, 1], [5, 3, 2], [5, 4, 1]];

type Case = { slots: OSlot[]; stats: Map<string, OStat>; size: number; label: string };

function makeCase(roll: ReturnType<typeof dice>, quarter: boolean): Case {
  const roster: { id: string; role: Role }[] = [];
  const shape = { GK: 2 + roll.int(2), DEF: 5 + roll.int(3), MID: 6 + roll.int(3), FWD: 4 + roll.int(3) };
  for (const role of ROLES) for (let i = 0; i < shape[role]; i += 1) roster.push({ id: `${role}${i + 1}`, role });
  const [d, m, f] = roll.pick(SHAPES);
  const take = (role: Role, n: number) => roll.shuffle(roster.filter((p) => p.role === role)).slice(0, n);
  let starters = [...take("GK", 1), ...take("DEF", d), ...take("MID", m), ...take("FWD", f)];
  // A volte una formazione incompleta.
  if (roll.chance(0.05)) starters = starters.slice(0, 8 + roll.int(3));
  const startIds = new Set(starters.map((p) => p.id));
  const bench = roll.shuffle(roster.filter((p) => !startIds.has(p.id)));
  const cap = roll.pick(starters);
  const vice = roll.pick(starters.filter((p) => p.id !== cap.id));
  const slots: OSlot[] = [
    ...starters.map((p) => ({ id: p.id, role: p.role, captain: p.id === cap.id, vice: p.id === vice.id, bench: null })),
    ...bench.map((p, i) => ({ id: p.id, role: p.role, captain: false, vice: false, bench: i + 1 })),
  ];
  const heldClub = roll.chance(0.25);
  const stats = new Map<string, OStat>();
  for (const p of roster) {
    const empty: OStat = { id: p.id, role: p.role, voto: null, goals: 0, assists: 0, yellow: 0, red: 0, penScored: 0, penMissed: 0, penSaved: 0, ownGoals: 0, conceded: 0, held: false };
    const kind = roll.next();
    if (heldClub && kind < 0.12) { stats.set(p.id, { ...empty, held: true }); continue; }
    if (kind < 0.18) continue; // nessuna riga: senza voto
    const sv = kind < 0.24; // riga senza voto ma con eventi sul tabellino
    const vote = 4 + roll.int(11) * 0.5 + (quarter && roll.chance(0.3) ? 0.25 : 0);
    stats.set(p.id, {
      ...empty,
      voto: sv ? null : vote,
      goals: roll.chance(0.12) ? 1 + roll.int(2) : 0,
      assists: roll.chance(0.12) ? 1 : 0,
      yellow: roll.chance(0.2) ? 1 : 0,
      red: roll.chance(0.03) ? 1 : 0,
      penScored: roll.chance(0.03) ? 1 : 0,
      penMissed: roll.chance(0.02) ? 1 : 0,
      penSaved: p.role === "GK" && roll.chance(0.05) ? 1 : 0,
      ownGoals: roll.chance(0.02) ? 1 : 0,
      conceded: p.role === "GK" ? roll.int(4) : 0,
    });
  }
  return { slots, stats, size: 11, label: `${shape.GK}${shape.DEF}${shape.MID}${shape.FWD}` };
}

function toEngine(c: Case) {
  const slots: LineupSlotInput[] = c.slots.map((s) => ({ playerId: s.id, isCaptain: s.captain, isVice: s.vice, role: s.role, benchOrder: s.bench ?? undefined }));
  const stats = new Map<string, PlayerStat>();
  for (const s of c.stats.values()) {
    stats.set(s.id, {
      playerId: s.id, role: s.role, voto: s.voto, goals: s.goals, assists: s.assists, yellowCards: s.yellow, redCards: s.red,
      penaltiesScored: s.penScored, penaltiesMissed: s.penMissed, penaltiesSaved: s.penSaved, ownGoals: s.ownGoals, goalsConceded: s.conceded,
      postponed: s.held || undefined,
    });
  }
  return { slots, stats };
}

export type FuzzReport = { runs: number; mismatches: string[]; byVariant: Record<string, number>; blockedQuarter: number; quarterRuns: number; negativeZero: number };

export function runFuzz(iterations: number, seed = 20261201): FuzzReport {
  const roll = dice(seed);
  const report: FuzzReport = { runs: 0, mismatches: [], byVariant: {}, blockedQuarter: 0, quarterRuns: 0, negativeZero: 0 };
  for (const variant of variants()) {
    const definition = applyLeagueRules(SEASON_DEFINITION, variant.league);
    for (let i = 0; i < iterations; i += 1) {
      const c = makeCase(roll, false);
      const { slots, stats } = toEngine(c);
      const expected = oracle(c.slots, c.stats, variant.oracle);
      let actual;
      try {
        actual = scoreLineup("t", slots, stats, definition);
      } catch (error) {
        report.mismatches.push(`[${variant.name}] il motore è andato in errore: ${error instanceof Error ? error.message : error}`);
        continue;
      }
      report.runs += 1;
      const numbers = [actual.total, actual.playersPoints, actual.captainModifier, actual.fairPlay, actual.defenseModifier, actual.reservePoints,
        ...actual.players.flatMap((p) => [p.playerPoints ?? 0, p.bonusPoints, p.malusPoints, p.fantavoto ?? 0])];
      if (numbers.some((v) => Object.is(v, -0))) report.negativeZero += 1;
      report.byVariant[variant.name] = (report.byVariant[variant.name] ?? 0) + 1;
      const diffs: string[] = [];
      const cmp = (what: string, a: number, b: number) => { if (Math.abs(a - b) > 0.0051) diffs.push(`${what}: motore ${a} ≠ oracolo ${b}`); };
      cmp("totale", actual.total, expected.total);
      cmp("punti giocatori", actual.playersPoints, expected.players);
      cmp("capitano", actual.captainModifier, expected.captainBonus);
      cmp("fair play", actual.fairPlay, expected.fair);
      cmp("difesa", actual.defenseModifier, expected.defense);
      cmp("riserva", actual.reservePoints, expected.reserve);
      if ((actual.captainPlayerId ?? null) !== expected.captainId) diffs.push(`capitano effettivo: motore ${actual.captainPlayerId} ≠ oracolo ${expected.captainId}`);
      const enginePitch = actual.players.map((p) => p.playerId).sort().join();
      if (enginePitch !== [...expected.onPitch].sort().join()) diffs.push(`chi gioca: motore ${enginePitch} ≠ oracolo ${[...expected.onPitch].sort().join()}`);
      for (const p of actual.players) {
        const want = expected.points.get(p.playerId);
        if (p.playerPoints === null && want === undefined) continue;
        if (p.playerPoints === null || want === undefined || Math.abs(p.playerPoints - want) > 0.0051) diffs.push(`fantavoto ${p.playerId}: motore ${p.playerPoints} ≠ oracolo ${want}`);
      }
      if (diffs.length > 0 && report.mismatches.length < 25) report.mismatches.push(`[${variant.name}] caso ${c.label}: ${diffs.join("; ")}`);
      else if (diffs.length > 0) report.mismatches.push("");
    }
  }
  // Voti a quarti di punto (6,25 ecc.): con la fascia sul voto il motore blocca la giornata.
  const def = applyLeagueRules(SEASON_DEFINITION, DEFAULT_LEAGUE_RULES);
  for (let i = 0; i < iterations; i += 1) {
    const c = makeCase(roll, true);
    const { slots, stats } = toEngine(c);
    report.quarterRuns += 1;
    try { scoreLineup("t", slots, stats, def); } catch (error) { if (error instanceof ScoreEngineError) report.blockedQuarter += 1; else throw error; }
  }
  report.mismatches = report.mismatches.filter(Boolean);
  return report;
}

if (process.argv[1]?.endsWith("fuzz-engine.ts")) {
  const report = runFuzz(Number(process.argv[2] ?? 4000));
  console.log(`Confronti motore ↔ oracolo: ${report.runs}`);
  for (const [name, n] of Object.entries(report.byVariant)) console.log(`  ${name}: ${n}`);
  console.log(`Differenze: ${report.mismatches.length}`);
  for (const line of report.mismatches.slice(0, 25)) console.log(`  - ${line}`);
  console.log(`Valori «-0» prodotti dal motore: ${report.negativeZero}`);
  console.log(`Voti a quarti di punto: ${report.blockedQuarter}/${report.quarterRuns} formazioni bloccate dalla fascia capitano`);
  process.exit(report.mismatches.length === 0 ? 0 : 1);
}
