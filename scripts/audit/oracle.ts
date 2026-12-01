// Secondo calcolo dei punteggi, scritto dal testo del regolamento (lib/rules/official-regulation.ts)
// senza importare il motore. Serve solo a controllare il motore: se i due non coincidono, uno dei due sbaglia.
export type Role = "GK" | "DEF" | "MID" | "FWD";

export type OStat = {
  id: string;
  role: Role;
  voto: number | null;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  penScored: number;
  penMissed: number;
  penSaved: number;
  ownGoals: number;
  conceded: number;
  /** Partita rinviata o sospesa. */
  held: boolean;
};

export type OSlot = { id: string; role: Role; captain: boolean; vice: boolean; bench: number | null };

export type ORules = {
  goal: number;
  assist: number;
  yellow: number;
  red: number;
  penScored: number;
  penMissed: number;
  penSaved: number;
  ownGoal: number;
  conceded: number;
  cleanSheet: number | null;
  /** null = capitano spento; 1 = fascia sul voto; altro = moltiplicatore. */
  captain: number | null;
  defense: boolean;
  fairPlay: number;
  empty: number;
  sixPolitical: boolean;
};

const SHAPES: [number, number, number][] = [[3, 4, 3], [3, 5, 2], [4, 3, 3], [4, 4, 2], [4, 5, 1], [5, 3, 2], [5, 4, 1]];

const r2 = (value: number) => Math.round((value + 1e-9) * 100) / 100;

function band(vote: number) {
  if (vote < 6) return -0.5;
  if (vote === 6) return 0.5;
  if (vote === 6.5) return 1;
  if (vote === 7) return 1.5;
  if (vote >= 7.5) return 2;
  return null;
}

function defenseBonus(average: number) {
  if (average >= 7) return 6;
  if (average >= 6.5) return 3;
  if (average >= 6) return 1;
  return 0;
}

export type OResult = {
  total: number;
  players: number;
  captainBonus: number;
  fair: number;
  defense: number;
  reserve: number;
  captainId: string | null;
  /** Fantavoto finale (con malus raddoppiato) di chi gioca, per id. */
  points: Map<string, number>;
  /** Fantavoto semplice (voto+bonus+malus) di chi gioca, per id. */
  fantavoto: Map<string, number>;
  onPitch: string[];
  blocked: string | null;
};

export function oracle(slots: OSlot[], stats: Map<string, OStat>, rules: ORules, size = 11): OResult {
  const starters = slots.filter((slot) => slot.bench === null).slice(0, size);
  const bench = slots.filter((slot) => slot.bench !== null).sort((a, b) => (a.bench ?? 0) - (b.bench ?? 0));
  const six = (id: string) => {
    const stat = stats.get(id);
    return Boolean(stat && stat.voto === null && stat.held && rules.sixPolitical);
  };
  const hasVote = (id: string) => (stats.get(id)?.voto ?? null) !== null || six(id);
  const shown = (id: string) => (six(id) ? 6 : stats.get(id)?.voto ?? null);

  // --- Chi gioca
  const have: Record<Role, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const slot of starters) have[slot.role] += 1;
  const used = new Set<string>();
  const onPitch: OSlot[] = [];
  let empty = Math.max(size - starters.length, 0);
  for (const starter of starters) {
    if (hasVote(starter.id)) {
      onPitch.push(starter);
      continue;
    }
    const same = bench.find((b) => !used.has(b.id) && b.role === starter.role && hasVote(b.id));
    if (same) {
      used.add(same.id);
      onPitch.push({ ...same, captain: false, vice: false });
      continue;
    }
    let other: OSlot | undefined;
    if (starter.role !== "GK") {
      other = bench.find((b) => {
        if (used.has(b.id) || b.role === starter.role || b.role === "GK" || !hasVote(b.id)) return false;
        const next = { ...have, [starter.role]: have[starter.role] - 1, [b.role]: have[b.role] + 1 };
        return SHAPES.some(([d, m, f]) => next.DEF <= d && next.MID <= m && next.FWD <= f && next.GK <= 1);
      });
    }
    if (other) {
      used.add(other.id);
      have[starter.role] -= 1;
      have[other.role] += 1;
      onPitch.push({ ...other, captain: false, vice: false });
      continue;
    }
    have[starter.role] -= 1;
    empty += 1;
  }

  // --- Capitano effettivo: capitano con voto pubblicato, altrimenti vice con voto pubblicato.
  const published = (id: string) => (stats.get(id)?.voto ?? null) !== null;
  const cap = starters.find((slot) => slot.captain);
  const vic = starters.find((slot) => slot.vice);
  const effective = cap && published(cap.id) ? cap.id : vic && published(vic.id) ? vic.id : null;

  // --- Fantavoti
  const fantavoto = new Map<string, number>();
  const points = new Map<string, number>();
  const rows: { id: string; role: Role; vote: number; yellow: number }[] = [];
  for (const slot of onPitch) {
    const stat = stats.get(slot.id);
    const vote = shown(slot.id);
    if (vote === null || !stat) continue;
    const political = six(slot.id);
    let plus = 0;
    let minus = 0;
    if (!political) {
      plus = stat.goals * rules.goal + stat.assists * rules.assist + stat.penScored * rules.penScored + stat.penSaved * rules.penSaved;
      if (slot.role === "GK" && rules.cleanSheet !== null && stat.conceded === 0) plus += rules.cleanSheet;
      minus = stat.yellow * rules.yellow + stat.red * rules.red + stat.penMissed * rules.penMissed + stat.ownGoals * rules.ownGoal;
      if (slot.role === "GK") minus += stat.conceded * rules.conceded;
    }
    plus = r2(plus);
    minus = r2(minus);
    const factor = slot.id === effective ? 2 : 1;
    fantavoto.set(slot.id, r2(vote + plus + minus));
    points.set(slot.id, r2(vote + plus + minus * factor));
    rows.push({ id: slot.id, role: slot.role, vote, yellow: stat.yellow });
  }
  const players = r2([...points.values()].reduce((sum, value) => sum + value, 0));

  // --- Capitano
  let captainBonus = 0;
  let blocked: string | null = null;
  if (effective && rules.captain !== null && !six(effective)) {
    if (rules.captain === 1) {
      const found = band(stats.get(effective)!.voto!);
      if (found === null) blocked = `voto capitano ${stats.get(effective)!.voto} fuori fascia`;
      else captainBonus = found;
    } else if (points.has(effective)) {
      captainBonus = r2(points.get(effective)! * (rules.captain - 1));
    }
  }
  // Capitano spento: nessun bonus. Il motore usa una fascia a zero.
  if (rules.captain === null) captainBonus = 0;

  // --- Fair play
  const fair = rows.length > 0 && rows.every((row) => row.yellow === 0) ? rules.fairPlay : 0;

  // --- Difesa: portiere con voto + 3 migliori difensori con voto (almeno 4 difensori votati)
  let defense = 0;
  if (rules.defense) {
    const keeper = rows.find((row) => row.role === "GK");
    const defenders = rows.filter((row) => row.role === "DEF").map((row) => row.vote).sort((a, b) => b - a);
    if (keeper && defenders.length >= 4) {
      const average = (keeper.vote + defenders[0] + defenders[1] + defenders[2]) / 4;
      defense = defenseBonus(average);
    }
  }

  const reserve = r2(empty * rules.empty);
  const total = r2(players + captainBonus + fair + defense + reserve);
  return { total, players, captainBonus, fair, defense, reserve, captainId: effective, points, fantavoto, onPitch: onPitch.map((slot) => slot.id), blocked };
}
