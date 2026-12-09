import { cache } from "react";
import { cleanPayEmail, hiddenProblem, parseHidden, type GameId } from "@/lib/games";
import { createAdminSupabase, hasServiceSupabaseEnv } from "@/lib/supabase/admin";

const HIDDEN_KEY = "hidden_games";
const PAY_EMAIL_KEY = "survivor_pay_email";

function missing(message: string) {
  return /platform_settings|schema cache|could not find|relation|does not exist/i.test(message);
}

/** Tutte le impostazioni, in una lettura sola per richiesta. Tabella non ancora creata: valori di partenza. */
const readAll = cache(async (): Promise<Map<string, unknown>> => {
  if (!hasServiceSupabaseEnv()) return new Map();
  const { data, error } = await createAdminSupabase().from("platform_settings").select("key, value");
  if (error) {
    if (missing(error.message)) return new Map();
    throw new Error(error.message);
  }
  return new Map((data ?? []).map((row: { key: string; value: unknown }) => [row.key, row.value]));
});

export async function readHiddenGames(): Promise<GameId[]> {
  return parseHidden((await readAll()).get(HIDDEN_KEY));
}

export async function readSurvivorPayEmail(): Promise<string> {
  return cleanPayEmail((await readAll()).get(PAY_EMAIL_KEY));
}

async function save(key: string, value: unknown, actorId: string) {
  const { error } = await createAdminSupabase()
    .from("platform_settings")
    .upsert({ key, value, updated_at: new Date().toISOString(), updated_by: actorId });
  if (error) {
    const wrapped = new Error(missing(error.message)
      ? "Manca la tabella delle impostazioni: va eseguita la migrazione 20261209091000_impostazioni_piattaforma.sql."
      : error.message) as Error & { status: number };
    wrapped.status = missing(error.message) ? 409 : 500;
    throw wrapped;
  }
}

export async function setHiddenGames(actorId: string, hidden: readonly GameId[]) {
  const clean = parseHidden(hidden);
  const problem = hiddenProblem(clean);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  await save(HIDDEN_KEY, clean, actorId);
  return clean;
}

/** Stringa vuota = nessuna email: il pagamento non si mostra. */
export async function setSurvivorPayEmail(actorId: string, value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  const email = cleanPayEmail(raw);
  if (raw && !email) throw Object.assign(new Error("L'email non sembra valida."), { status: 400 });
  await save(PAY_EMAIL_KEY, email, actorId);
  return email;
}
