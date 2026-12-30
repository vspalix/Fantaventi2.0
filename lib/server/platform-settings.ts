import { cache } from "react";
import { cleanBank, cleanFee, cleanPayLink, cleanTelegramLink, DEFAULT_PAYPAL_URL, GAME_IDS, LIST_VERSION, parseHidden, type GameId, type PayInfo } from "@/lib/games";
import { createAdminSupabase, hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { alertsIssue, cleanAlerts, type SurvivorAlertSettings } from "@/lib/survivor/alerts";
import type { Competition } from "@/lib/survivor/competition";

const HIDDEN_KEY = "hidden_games";
const TELEGRAM_KEY = "telegram_group_link";
/** Ogni gioco ha il suo conto: le due coppie di voci sono indipendenti. */
const PAY_KEYS: Record<Competition, { link: string; bank: string }> = {
  "serie-a": { link: "survivor_pay_link", bank: "survivor_pay_bank" },
  premier: { link: "lms_pay_link", bank: "lms_pay_bank" },
};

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

const FEE_KEYS: Record<Competition, string> = { "serie-a": "survivor_fee", premier: "lms_fee" };

/** La quota d'iscrizione di un gioco, usata solo dal pannello admin per i conti. Null se non è stata scritta. */
export async function readGameFee(competition: Competition): Promise<number | null> {
  return cleanFee((await readAll()).get(FEE_KEYS[competition]));
}

export async function setGameFee(actorId: string, competition: Competition, input: unknown) {
  const raw = typeof input === "string" ? input.trim() : "";
  const fee = cleanFee(raw);
  if (raw && fee === null) throw Object.assign(new Error("Scrivi la quota in euro, per esempio 10."), { status: 400 });
  await save(FEE_KEYS[competition], fee ?? 0, actorId);
}

/** Come si paga un gioco. Il link di PayPal ha sempre un valore (quello di partenza); il bonifico solo se l'admin ha messo le coordinate. */
export async function readGamePay(competition: Competition = "serie-a"): Promise<PayInfo> {
  const all = await readAll();
  const keys = PAY_KEYS[competition];
  return { paypalUrl: cleanPayLink(all.get(keys.link)) || DEFAULT_PAYPAL_URL, bank: cleanBank(all.get(keys.bank)) };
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
  // L'elenco salvato dice tutto quello che si sa: da qui in poi un gioco che non c'è dentro è aperto.
  const clean = GAME_IDS.filter((game) => Array.isArray(hidden) && hidden.includes(game));
  await save(HIDDEN_KEY, [...clean, LIST_VERSION], actorId);
  return clean;
}

/** Link vuoto = si torna a quello di partenza. Coordinate vuote = niente bonifico. */
export async function setGamePay(actorId: string, competition: Competition, input: { paypalUrl?: unknown; bank?: unknown }) {
  const keys = PAY_KEYS[competition];
  if (input.paypalUrl !== undefined) {
    const raw = typeof input.paypalUrl === "string" ? input.paypalUrl.trim() : "";
    const link = cleanPayLink(raw);
    if (raw && !link) throw Object.assign(new Error("Il link deve iniziare con https:// e non avere spazi."), { status: 400 });
    await save(keys.link, link, actorId);
  }
  if (input.bank !== undefined) await save(keys.bank, cleanBank(input.bank), actorId);
}

/** Il gruppo Telegram degli iscritti. Vuoto: il tasto non compare. */
export async function readTelegramGroup(): Promise<string> {
  return cleanTelegramLink((await readAll()).get(TELEGRAM_KEY));
}

export async function setTelegramGroup(actorId: string, input: unknown) {
  const raw = typeof input === "string" ? input.trim() : "";
  const link = cleanTelegramLink(raw);
  if (raw && !link) throw Object.assign(new Error("Serve il link d'invito del gruppo, che inizia con https://t.me/"), { status: 400 });
  await save(TELEGRAM_KEY, link, actorId);
}

const ARCHIVE_KEY = "archived_tournaments";

/** I tornei di Survivor e Last Man Standing in archivio: li vede solo l'admin. */
export async function readArchivedTournaments(): Promise<string[]> {
  const value = (await readAll()).get(ARCHIVE_KEY);
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

export async function setTournamentArchived(actorId: string, id: string, archived: boolean) {
  const others = (await readArchivedTournaments()).filter((item) => item !== id);
  await save(ARCHIVE_KEY, archived ? [...others, id] : others, actorId);
}

const alertsKey = (competition: Competition) => `survivor_alerts:${competition}`;

/** Gli avvisi «scegli la squadra» di un gioco; senza tabella o senza voce valgono quelli di partenza. */
export async function readSurvivorAlerts(competition: Competition): Promise<SurvivorAlertSettings> {
  return cleanAlerts(competition, (await readAll()).get(alertsKey(competition)));
}

export async function setSurvivorAlerts(actorId: string, competition: Competition, input: unknown) {
  const issue = alertsIssue(input);
  if (issue) throw Object.assign(new Error(issue), { status: 400 });
  const clean = cleanAlerts(competition, input);
  await save(alertsKey(competition), clean, actorId);
  return clean;
}
