// L'ultima pagina di lega già vista, per rimostrarla subito mentre arriva quella aggiornata.
// Sta nella memoria del dispositivo (lib/client-memory.ts) e si svuota con lei.
import { forget, recall, remember } from "@/lib/client-memory";
import type { LeagueHubData } from "@/lib/types";

/** Oltre questa età si aspetta la pagina nuova, come la prima volta. */
export const HUB_KEEP_MS = 10 * 60 * 1000;

type Kept = { hub: LeagueHubData; at: number };

function keyOf(leagueId: string) {
  return `hub:${leagueId}`;
}

export function rememberHub(hub: LeagueHubData, now = Date.now()) {
  remember(keyOf(hub.league.id), { hub, at: now } satisfies Kept);
}

export function recallHub(leagueId: string, now = Date.now()) {
  const kept = recall<Kept>(keyOf(leagueId));
  return kept && now - kept.at <= HUB_KEEP_MS ? kept.hub : null;
}

/** Dopo un cambio fatto altrove (per esempio la rosa) la versione tenuta non vale più. */
export function forgetHub(leagueId: string) {
  forget(keyOf(leagueId));
}
