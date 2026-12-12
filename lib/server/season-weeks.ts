import type { SupabaseClient } from "@supabase/supabase-js";
import { listPlayableSeasons } from "@/lib/server/catalog";
import { shared, SHARED_TAGS } from "@/lib/server/shared-cache";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type SeasonWeekId = { id: string; number: number };

async function readWeekIds(admin: SupabaseClient, seasonId: string) {
  const { data, error } = await admin.from("gameweeks").select("id, number").eq("season_id", seasonId);
  if (error) throw new Error(error.message);
  return (data ?? []) as SeasonWeekId[];
}

const sharedWeekIds = shared(SHARED_TAGS.seasons, 60, (seasonId: string) => readWeekIds(createAdminSupabase(), seasonId));

/**
 * Codici e numeri delle giornate di una stagione. Qui non vanno stato e scadenze, che cambiano.
 * In memoria stanno solo le stagioni aperte: quelle di prova nascono e spariscono.
 */
export async function seasonWeekIds(admin: SupabaseClient, seasonId: string) {
  const playable = await listPlayableSeasons(admin).catch(() => []);
  if (!playable.some((season) => season.id === seasonId)) return readWeekIds(admin, seasonId);
  const stored = await sharedWeekIds(seasonId);
  // Un calendario vuoto in memoria non fa testo: così il primo caricamento si vede subito.
  return stored.length > 0 ? stored : readWeekIds(admin, seasonId);
}
