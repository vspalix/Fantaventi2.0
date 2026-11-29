// Le righe di una formazione lette insieme alla formazione stessa (`lineups(…, lineup_slots(…))`).
// Leggerle a parte costa una richiesta ogni mille righe: venti volte più viaggi al database.

export type SlotRecord = {
  player_id: string;
  is_captain: boolean;
  is_vice_captain: boolean;
  is_starter?: boolean;
  slot_order?: number;
};

export type EmbeddedSlots = SlotRecord[] | SlotRecord | null | undefined;

export const SLOT_COLUMNS = "player_id, is_captain, is_vice_captain, is_starter, slot_order";
/** Database senza le colonne della panchina. */
export const BASIC_SLOT_COLUMNS = "player_id, is_captain, is_vice_captain";
export const MISSING_BENCH = /is_starter|slot_order/i;

/** Le righe in ordine di calciatore: il database, da solo, non garantisce nessun ordine. */
export function slotsInOrder(slots: EmbeddedSlots): SlotRecord[] {
  const list = !slots ? [] : Array.isArray(slots) ? slots : [slots];
  return [...list].sort((left, right) => (left.player_id < right.player_id ? -1 : left.player_id > right.player_id ? 1 : 0));
}
