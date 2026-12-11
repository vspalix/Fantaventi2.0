// Player Survivor: le regole, senza database né rete. Prove in scripts/test-player-survivor.ts.
export type Role = "DEF" | "MID" | "FWD";
export type Outcome = "pending" | "hit" | "miss";

/** Le quattro caselle: la quarta (centrocampista) si guadagna nel turno prima. */
export const SLOTS: { slot: number; role: Role }[] = [
  { slot: 1, role: "DEF" },
  { slot: 2, role: "MID" },
  { slot: 3, role: "FWD" },
  { slot: 4, role: "MID" },
];

export const ROLE_NAMES: Record<Role, string> = { DEF: "Difensore", MID: "Centrocampista", FWD: "Attaccante" };

export function roleOfSlot(slot: number): Role {
  return SLOTS.find((item) => item.slot === slot)?.role ?? "MID";
}

/** Tiri in porta che servono: all'attaccante ne occorrono due. */
export function shotsNeeded(role: Role) {
  return role === "FWD" ? 2 : 1;
}

export type Stat = { goals: number; cards: number; shots: number };

/** Va a segno con un gol, un cartellino o abbastanza tiri in porta. */
export function isHit(role: Role, stat: Stat) {
  return stat.goals > 0 || stat.cards > 0 || stat.shots >= shotsNeeded(role);
}

/** La quarta scelta vale un turno: solo se difensore, centrocampista e attaccante di prima sono andati tutti a segno. */
export function hasFourth(previous: { slot: number; outcome: Outcome }[]) {
  return [1, 2, 3].every((slot) => previous.some((pick) => pick.slot === slot && pick.outcome === "hit"));
}

export function slotsFor(fourth: boolean) {
  return fourth ? SLOTS : SLOTS.slice(0, 3);
}

export type Choice = { slot: number; playerId: string };

/** Perché la scelta non si può salvare; `null` se va bene. `used` sono i calciatori dei turni precedenti. */
export function choiceProblem(
  choices: Choice[],
  fourth: boolean,
  pool: Map<string, { role: Role; playing: boolean }>,
  used: Set<string>,
): string | null {
  const slots = slotsFor(fourth);
  if (choices.length !== slots.length || !slots.every((item) => choices.some((choice) => choice.slot === item.slot))) {
    return `Scegli tutti e ${slots.length} i calciatori.`;
  }
  if (new Set(choices.map((choice) => choice.playerId)).size !== choices.length) return "Hai scelto lo stesso calciatore due volte.";
  for (const choice of choices) {
    const player = pool.get(choice.playerId);
    if (!player || player.role !== roleOfSlot(choice.slot)) return "Un calciatore non è del ruolo richiesto.";
    if (used.has(choice.playerId)) return "Un calciatore l'hai già usato.";
    if (!player.playing) return "Un calciatore non ha partite in questa giornata.";
  }
  return null;
}

/**
 * Il risultato di una scelta. Rinviata o senza partita: persa. Dati non ancora arrivati: in attesa.
 * Calciatore che nella partita non risulta: perso.
 */
export function pickOutcome(
  slot: number,
  match: "played" | "pending" | "none",
  stat: (Stat & { found: boolean }) | null,
): Outcome {
  if (match === "none") return "miss";
  if (!stat) return "pending";
  return stat.found && isHit(roleOfSlot(slot), stat) ? "hit" : "miss";
}

/**
 * Chi vince dopo un turno. Resta un solo vivo (con almeno due iscritti): ha vinto.
 * Cadono tutti insieme: si dividono il premio. Un torneo di prova con un solo iscritto va avanti.
 */
export function winnersAfter(entrants: number, alive: string[], outNow: string[]): string[] | null {
  if (alive.length === 0) return outNow;
  if (alive.length === 1 && entrants > 1) return alive;
  return null;
}
