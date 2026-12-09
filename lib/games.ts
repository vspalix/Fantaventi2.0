// I giochi della piattaforma e quali si vedono. Senza database né rete: prove in scripts/test-games.ts.
// «Nascosto» vuol dire solo non visibile agli utenti: calcoli, letture e cron di quel gioco continuano.

export type GameId = "fantaventi" | "survivor";
export const GAME_IDS: readonly GameId[] = ["fantaventi", "survivor"];

export const GAME_NAMES: Record<GameId, string> = { fantaventi: "FantaVenti", survivor: "FantaSurvivor" };

/** Le pagine di ogni gioco. «/» e le pagine comuni (account, accesso, termini…) non appartengono a nessuno. */
const PREFIXES: Record<GameId, readonly string[]> = {
  fantaventi: ["/leghe", "/rosa", "/calendario", "/albo", "/join"],
  survivor: ["/survivor"],
};

export function gameOfPath(path: string): GameId | null {
  for (const game of GAME_IDS) {
    if (PREFIXES[game].some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return game;
  }
  return null;
}

/** Dal valore salvato ai giochi nascosti: ciò che non si riconosce si ignora. */
export function parseHidden(value: unknown): GameId[] {
  if (!Array.isArray(value)) return [];
  return GAME_IDS.filter((game) => value.includes(game));
}

/** Chi gestisce la piattaforma vede tutto; gli altri solo i giochi non nascosti. */
export function visibleGames(hidden: readonly GameId[], superAdmin: boolean): GameId[] {
  return superAdmin ? [...GAME_IDS] : GAME_IDS.filter((game) => !hidden.includes(game));
}

/** Non si possono nascondere tutti i giochi: gli utenti non avrebbero dove andare. */
export function hiddenProblem(hidden: readonly GameId[]): string | null {
  return GAME_IDS.every((game) => hidden.includes(game)) ? "Almeno un gioco deve restare visibile agli utenti." : null;
}

/** Email per il pagamento: vuota se non è una email plausibile. */
export function cleanPayEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : "";
}
