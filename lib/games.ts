// I giochi della piattaforma e quali si vedono. Senza database né rete: prove in scripts/test-games.ts.
// «Nascosto» vuol dire solo non visibile agli utenti: calcoli, letture e cron di quel gioco continuano.

export type GameId = "fantaventi" | "survivor" | "lms";
export const GAME_IDS: readonly GameId[] = ["fantaventi", "survivor", "lms"];

export const GAME_NAMES: Record<GameId, string> = { fantaventi: "FantaVenti", survivor: "FantaSurvivor", lms: "Last Man Standing" };

/** La prima pagina di ogni gioco. */
export const GAME_HOMES: Record<GameId, string> = { fantaventi: "/", survivor: "/survivor", lms: "/last-man-standing" };

/** Le pagine di ogni gioco. «/» e le pagine comuni (account, accesso, termini…) non appartengono a nessuno. */
const PREFIXES: Record<GameId, readonly string[]> = {
  fantaventi: ["/leghe", "/rosa", "/calendario", "/albo", "/join", "/faq"],
  survivor: ["/survivor"],
  lms: ["/last-man-standing"],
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

/** Le card della pagina iniziale per chi non ha fatto l'accesso: i due giochi a eliminazione non nascosti (mai il super admin, che lì non c'è). */
export function landingGames(hidden: readonly GameId[]): GameId[] {
  return visibleGames(hidden, false).filter((game) => game === "survivor" || game === "lms");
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
