// Correzioni di punteggio decise dall'admin: valgono per una squadra, in una giornata, in una sola lega.
// Stanno tra le impostazioni della lega e le scrive solo il server. Senza altri import: le usano
// regole, calcolo e schermate.

export type PointAdjustment = {
  id: string;
  teamId: string;
  matchday: number;
  points: number;
  reason: string;
};

/** Quanto si può togliere o dare con una correzione, a passi di mezzo punto. */
export const ADJUSTMENT_LIMIT = 50;
export const REASON_MIN = 3;
export const REASON_MAX = 120;

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function parsePointAdjustments(value: unknown): PointAdjustment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PointAdjustment[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<PointAdjustment>;
    const matchday = Number(row.matchday);
    const points = Number(row.points);
    if (typeof row.id !== "string" || typeof row.teamId !== "string") return [];
    if (!Number.isInteger(matchday) || matchday < 1 || !Number.isFinite(points) || points === 0) return [];
    return [{ id: row.id, teamId: row.teamId, matchday, points: round2(points), reason: typeof row.reason === "string" ? row.reason : "" }];
  });
}

/** Il messaggio se la correzione scritta non va bene, altrimenti `null`. */
export function adjustmentIssue(points: unknown, reason: unknown) {
  const value = Number(points);
  if (!Number.isFinite(value) || value === 0) return "Scegli quanti punti dare o togliere.";
  if (Math.abs(value) > ADJUSTMENT_LIMIT || !Number.isInteger(value * 2)) {
    return `La correzione va a passi di mezzo punto, fino a ${ADJUSTMENT_LIMIT}.`;
  }
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length < REASON_MIN) return "Scrivi il motivo: lo leggono i partecipanti.";
  if (text.length > REASON_MAX) return `Il motivo è troppo lungo: al massimo ${REASON_MAX} caratteri.`;
  return null;
}

/** La somma delle correzioni di una squadra in una giornata, con i motivi. */
export function adjustmentOf(list: readonly PointAdjustment[], teamId: string, matchday: number) {
  const own = list.filter((item) => item.teamId === teamId && item.matchday === matchday);
  return {
    points: round2(own.reduce((sum, item) => sum + item.points, 0)),
    reason: own.map((item) => item.reason).filter(Boolean).join(" · "),
  };
}

/**
 * Somma le correzioni ai punti già calcolati (chiave `squadra:giornata`). Chi in quella giornata
 * non ha punti resta senza: una correzione non deve prendere il posto della media o del vuoto.
 */
export function applyAdjustments(
  points: Map<string, number>,
  list: readonly PointAdjustment[],
  gameweeks: readonly { id: string; number: number }[],
) {
  if (list.length === 0) return points;
  const weekIds = new Map(gameweeks.map((week) => [week.number, week.id]));
  for (const item of list) {
    const key = `${item.teamId}:${weekIds.get(item.matchday) ?? ""}`;
    const current = points.get(key);
    if (current !== undefined) points.set(key, round2(current + item.points));
  }
  return points;
}
