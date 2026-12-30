// I giochi della piattaforma e quali si vedono. Senza database né rete: prove in scripts/test-games.ts.
// «Nascosto» vuol dire solo non visibile agli utenti: calcoli, letture e cron di quel gioco continuano.

export type GameId = "fantaventi" | "survivor" | "lms" | "player-survivor";
export const GAME_IDS: readonly GameId[] = ["fantaventi", "survivor", "lms", "player-survivor"];

export const GAME_NAMES: Record<GameId, string> = { fantaventi: "FantaVenti", survivor: "Survivor", lms: "Last Man Standing", "player-survivor": "Player Survivor" };

/**
 * «Coming soon»: il gioco si vede ma non ci si entra; il super admin lo apre lo stesso per provarlo.
 * Per aprirlo a tutti basta toglierlo da qui.
 */
export const COMING_SOON: readonly GameId[] = ["lms"];

export function comingSoon(game: GameId, superAdmin = false): boolean {
  return !superAdmin && COMING_SOON.includes(game);
}

/** I nomi corti, per le file di pulsanti del pannello admin. */
export const GAME_SHORT_NAMES: Record<GameId, string> = { fantaventi: "FantaVenti", survivor: "Survivor", lms: "Last Man", "player-survivor": "Player" };

/** La prima pagina di ogni gioco. */
export const GAME_HOMES: Record<GameId, string> = { fantaventi: "/", survivor: "/survivor", lms: "/last-man-standing", "player-survivor": "/player-survivor" };

/** Le pagine di ogni gioco. «/» e le pagine comuni (account, accesso, termini…) non appartengono a nessuno. */
const PREFIXES: Record<GameId, readonly string[]> = {
  fantaventi: ["/leghe", "/rosa", "/calendario", "/albo", "/join", "/faq"],
  survivor: ["/survivor"],
  lms: ["/last-man-standing"],
  "player-survivor": ["/player-survivor"],
};

/** Dopo l'accesso si torna alla pagina di un gioco solo se è proprio la sua prima pagina (niente indirizzi esterni). */
export function safeGamePath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return Object.values(GAME_HOMES).some((home) => home !== "/" && home === raw) ? raw : null;
}

export function gameOfPath(path: string): GameId | null {
  for (const game of GAME_IDS) {
    if (PREFIXES[game].some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return game;
  }
  return null;
}

/**
 * I giochi che nascono nascosti: l'admin li apre dalle impostazioni del gioco (Admin › Giochi) quando sono pronti.
 * Un elenco salvato prima che un gioco esistesse non lo nomina, quindi non può dire che è aperto:
 * l'elenco nuovo porta in fondo `LIST_VERSION`, e solo da lì in poi vale quello che dice.
 */
export const DEFAULT_HIDDEN: readonly GameId[] = ["player-survivor"];
export const LIST_VERSION = "v2";

/** Dal valore salvato ai giochi nascosti: ciò che non si riconosce si ignora. Senza valore, quelli nascosti di partenza. */
export function parseHidden(value: unknown): GameId[] {
  if (!Array.isArray(value)) return [...DEFAULT_HIDDEN];
  const listed = GAME_IDS.filter((game) => value.includes(game));
  if (value.includes(LIST_VERSION)) return listed;
  return GAME_IDS.filter((game) => listed.includes(game) || DEFAULT_HIDDEN.includes(game));
}

/** Chi gestisce la piattaforma vede tutto; gli altri solo i giochi non nascosti. */
export function visibleGames(hidden: readonly GameId[], superAdmin: boolean): GameId[] {
  return superAdmin ? [...GAME_IDS] : GAME_IDS.filter((game) => !hidden.includes(game));
}

/** Le card della pagina iniziale per chi non ha fatto l'accesso: i giochi non nascosti (mai il super admin, che lì non c'è). */
export function landingGames(hidden: readonly GameId[]): GameId[] {
  return visibleGames(hidden, false);
}

/** Dove porta «Paga con PayPal» se l'admin non ha messo un link suo: l'invio di denaro di PayPal. */
export const DEFAULT_PAYPAL_URL = "https://www.paypal.com/myaccount/transfer/homepage";

/** Link di pagamento: solo https, senza spazi. Vuoto o non valido = nessun link. */
export function cleanPayLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw || raw.length > 500 || /\s/.test(raw)) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname.includes(".") ? url.toString() : "";
  } catch {
    return "";
  }
}

/** Coordinate del bonifico, come testo libero (intestatario, IBAN, banca). A capo e spazi interni restano. */
export function cleanBank(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean).join("\n").slice(0, 600);
}

export type PayInfo = { paypalUrl: string; bank: string };

/** La quota d'iscrizione in euro, al massimo coi centesimi. Vuota o non valida = non impostata. */
export function cleanFee(value: unknown): number | null {
  const amount = typeof value === "string" ? Number(value.trim().replace(",", ".")) : typeof value === "number" ? value : NaN;
  return Number.isFinite(amount) && amount > 0 && amount <= 10_000 ? Math.round(amount * 100) / 100 : null;
}

/** Sull'account (app_metadata, lo scrive solo il server): il gruppo in cui si è già toccato «Entra». */
export const TELEGRAM_JOINED_KEY = "telegram_group_joined";

/** Il link da mostrare a quella persona: nessuno se ha già toccato quello. Con un gruppo nuovo ricompare. */
export function telegramToShow(link: string, metadata: Record<string, unknown> | null | undefined): string {
  return link && metadata?.[TELEGRAM_JOINED_KEY] === link ? "" : link;
}

/** Link d'invito al gruppo Telegram: solo t.me, anche scritto senza https://. Vuoto o non valido = nessun tasto. */
export function cleanTelegramLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const typed = value.trim();
  const link = cleanPayLink(/^(t|telegram)\.me\//i.test(typed) ? `https://${typed}` : typed);
  if (!link) return "";
  const url = new URL(link);
  return (url.hostname === "t.me" || url.hostname === "telegram.me") && url.pathname.length > 1 ? link : "";
}
