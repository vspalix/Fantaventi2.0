import { isSuperAdmin } from "@/lib/server/platform-role";
import type { createAdminSupabase } from "@/lib/supabase/admin";

/**
 * Chi può lavorare sui dati di una stagione (calendario, voti, listone): il super admin,
 * anche senza una lega sua, oppure chi ha creato una lega di quella stagione.
 * Si aggiunge al controllo della pagina o dell'API, non lo sostituisce.
 */
export async function assertSeasonAccess(
  admin: ReturnType<typeof createAdminSupabase>,
  userId: string,
  seasonId: string,
  message: string,
) {
  if (await isSuperAdmin(userId)) return;
  const owned = await admin
    .from("private_leagues")
    .select("id")
    .eq("owner_user_id", userId)
    .eq("season_id", seasonId)
    .limit(1);
  if (owned.error) throw new Error(owned.error.message);
  if (!owned.data?.length) throw Object.assign(new Error(message), { status: 403 });
}
