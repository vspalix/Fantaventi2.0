// Nome e cognome di chi gioca: gli account creati prima che fossero obbligatori possono non averli.
import { cleanName } from "@/lib/registration";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type PlayerName = { firstName: string; lastName: string };

function fail(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

/** Ciò che manca da scrivere, con quello che c'è già; `null` se nome e cognome ci sono tutti e due. */
export async function missingName(userId: string): Promise<PlayerName | null> {
  const { data, error } = await createAdminSupabase().from("profiles").select("first_name, last_name").eq("id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  const firstName = ((data?.first_name as string | null | undefined) ?? "").trim();
  const lastName = ((data?.last_name as string | null | undefined) ?? "").trim();
  return firstName && lastName ? null : { firstName, lastName };
}

export async function saveName(userId: string, input: { firstName?: unknown; lastName?: unknown }) {
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  const firstName = cleanName(text(input.firstName), "Il nome");
  const lastName = cleanName(text(input.lastName), "Il cognome");
  if (!firstName || !lastName) throw fail("Scrivi nome e cognome.", 400);
  const saved = await createAdminSupabase().from("profiles").update({ first_name: firstName, last_name: lastName }).eq("id", userId).select("id").maybeSingle();
  if (saved.error) throw new Error(saved.error.message);
  if (!saved.data) throw fail("Profilo non trovato. Esci, accedi di nuovo e riprova.", 404);
}
