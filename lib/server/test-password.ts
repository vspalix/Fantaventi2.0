import { randomBytes } from "node:crypto";
import { inParallel } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

/**
 * La password delle squadre di prova. Sta nelle impostazioni del server (TEST_TEAM_PASSWORD), mai nel
 * codice: il repository è pubblico. Senza impostazione ogni squadra nasce con una password casuale
 * che nessuno conosce: le squadre funzionano lo stesso, solo non ci si può entrare.
 */
export function testTeamPassword(): string {
  const configured = process.env.TEST_TEAM_PASSWORD?.trim();
  if (configured && configured.length >= 12) return configured;
  return randomBytes(18).toString("base64url");
}

const TEST_DOMAIN = "@fantaventi.test";

/**
 * Una password nuova, uguale per tutte le utenze di prova (`…@fantaventi.test`): la vecchia, rimasta
 * nella cronologia del repository pubblico, smette di aprirle. Le utenze vere non si toccano.
 * La password si restituisce una volta sola, per mostrarla all'admin: non si salva da nessuna parte.
 */
export async function renewTestPasswords(): Promise<{ password: string; changed: number }> {
  const admin = createAdminSupabase();
  const password = randomBytes(18).toString("base64url");
  const ids: string[] = [];
  for (let page = 1; ; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (listed.error) throw new Error(listed.error.message);
    for (const user of listed.data.users) {
      if (user.email?.toLowerCase().endsWith(TEST_DOMAIN)) ids.push(user.id);
    }
    if (listed.data.users.length < 200) break;
  }
  const results = await inParallel(ids, (id) => admin.auth.admin.updateUserById(id, { password }));
  const failed = results.find((result) => result.error);
  if (failed?.error) throw new Error(failed.error.message);
  return { password, changed: ids.length };
}
