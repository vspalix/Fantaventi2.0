// Quando una persona ha aperto l'app. Sta sull'account (app_metadata, lo scrive solo il server):
// l'ultimo giorno e, in un numero solo, in quali dei 30 giorni fino a quello è entrata.
// Senza database né rete: prove in scripts/test-admin-dashboard.ts.

export const SEEN_DAY_KEY = "seen_day";
export const SEEN_MASK_KEY = "seen_mask";
/** Su quanti giorni si conta chi entra più spesso. */
export const SEEN_WINDOW = 30;
const DAY = 86_400_000;
const FULL = 2 ** SEEN_WINDOW - 1;

type Metadata = Record<string, unknown> | null | undefined;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** L'ultimo giorno («2026-12-15») in cui ha aperto l'app; null se non si sa. */
export function seenDay(metadata: Metadata): string | null {
  const value = metadata?.[SEEN_DAY_KEY];
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** I giorni degli ultimi 30 in cui è entrata, spostati a oggi. */
function maskAt(metadata: Metadata, today: string) {
  const day = seenDay(metadata);
  if (!day) return 0;
  const ago = Math.max(0, daysBetween(day, today));
  const mask = Number(metadata?.[SEEN_MASK_KEY]) || 0;
  return ago >= SEEN_WINDOW ? 0 : (mask * 2 ** ago) % (FULL + 1);
}

/** Cosa scrivere alla prima apertura di un giorno nuovo; null se oggi è già segnato. */
export function nextVisit(metadata: Metadata, today: string): Record<string, string | number> | null {
  if (seenDay(metadata) === today) return null;
  return { [SEEN_DAY_KEY]: today, [SEEN_MASK_KEY]: maskAt(metadata, today) + 1 };
}

/** In quanti giorni diversi, negli ultimi 30, ha aperto l'app. */
export function visitDays(metadata: Metadata, today: string) {
  return maskAt(metadata, today).toString(2).replaceAll("0", "").length;
}
