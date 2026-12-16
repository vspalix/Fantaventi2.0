import type { User } from "@supabase/supabase-js";
import { romeDay } from "@/lib/admin-dashboard";
import { nextVisit } from "@/lib/access-days";
import { onVercel } from "@/lib/outbound";
import { reportError } from "@/lib/server/error-report";
import { createAdminSupabase } from "@/lib/supabase/admin";

/** Segna che oggi la persona ha aperto l'app: una scrittura al giorno, e solo dal sito vero. */
export async function recordVisit(user: Pick<User, "id" | "app_metadata">) {
  if (!onVercel()) return;
  const patch = nextVisit(user.app_metadata, romeDay(Date.now()));
  if (!patch) return;
  try {
    const { error } = await createAdminSupabase().auth.admin.updateUserById(user.id, { app_metadata: patch });
    if (error) throw new Error(error.message);
  } catch (error) {
    await reportError("Ultimo accesso", error);
  }
}
