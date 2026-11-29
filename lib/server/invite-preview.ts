// Cosa si mostra a chi apre un invito senza avere ancora fatto l'accesso:
// solo il nome della lega e quante squadre ci sono. Serve il codice esatto.
import { cache } from "react";
import { reportError } from "@/lib/server/error-report";
import { createAdminSupabase, hasServiceSupabaseEnv } from "@/lib/supabase/admin";

export type InvitePreview = { name: string; teams: number };

export const loadInvitePreview = cache(async (code: string | null): Promise<InvitePreview | null> => {
  if (!code || !hasServiceSupabaseEnv()) return null;
  try {
    const admin = createAdminSupabase();
    const league = await admin
      .from("private_leagues")
      .select("id, name, is_sandbox")
      .eq("join_code", code)
      .maybeSingle();
    if (league.error) throw new Error(league.error.message);
    if (!league.data || league.data.is_sandbox) return null;
    const members = await admin
      .from("private_league_members")
      .select("fantasy_team_id", { count: "exact", head: true })
      .eq("private_league_id", league.data.id as string);
    if (members.error) throw new Error(members.error.message);
    return { name: String(league.data.name), teams: members.count ?? 0 };
  } catch (error) {
    // Senza anteprima l'accesso funziona lo stesso.
    void reportError("Anteprima di un invito", error);
    return null;
  }
});
