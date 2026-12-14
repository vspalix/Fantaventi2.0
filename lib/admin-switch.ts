// Dove porta il passaggio tra gioco e area admin: si resta sullo stesso gioco. Solo calcoli.
import { ADMIN_GAME_PAGES, ADMIN_HOME, ADMIN_LINKS } from "@/lib/admin-area";
import { gameTab, type GameTab } from "@/lib/admin-game-tabs";
import { GAME_HOMES, GAME_IDS, gameOfPath, type GameId } from "@/lib/games";

const inside = (pathname: string, page: string) => pathname === page || pathname.startsWith(`${page}/`);

/** Le pagine comuni (account, scelta del gioco) non sono di nessun gioco; «/» è la Home di FantaVenti. */
const playerGame = (pathname: string) => (pathname === "/" ? "fantaventi" : gameOfPath(pathname));

/** Di che gioco è la pagina admin; `gioco` è il filtro scritto nell'indirizzo. */
export function gameOfAdminPath(pathname: string, gioco: string | null): GameId | null {
  const own = GAME_IDS.find((game) => inside(pathname, ADMIN_GAME_PAGES[game]));
  if (own) return own;
  const fanta = [ADMIN_LINKS.matchday, ADMIN_LINKS.votes, ADMIN_LINKS.leagues, ADMIN_LINKS.rules];
  if (fanta.some((page) => inside(pathname, page.href))) return "fantaventi";
  return GAME_IDS.find((game) => game === gioco) ?? null;
}

/** Dalla schermata di un gioco alla sua pagina admin; da tutto il resto alla Dashboard. */
export function adminDestination(pathname: string) {
  const game = playerGame(pathname);
  return game ? ADMIN_GAME_PAGES[game] : ADMIN_HOME.href;
}

/**
 * Il ritorno: al gioco della pagina admin, nel punto in cui si era se è dello stesso gioco.
 * Dalle pagine che non sono di un gioco si torna dove si era.
 */
export function playerDestination(pathname: string, gioco: string | null, last: string | null) {
  // Solo indirizzi del sito: ciò che sta nel browser non è fidato.
  const saved = last && last.startsWith("/") && !last.startsWith("//") && !last.startsWith("/admin") ? last : null;
  const game = gameOfAdminPath(pathname, gioco);
  if (!game) return { path: saved ?? "/", game: saved ? playerGame(saved.split("?")[0]) : null };
  return { path: saved && playerGame(saved.split("?")[0]) === game ? saved : GAME_HOMES[game], game };
}

/** La scheda che si sta guardando, per ritrovarla nell'altro gioco. */
export function gameSection(pathname: string, scheda: string | null): GameTab {
  if (inside(pathname, ADMIN_LINKS.matchday.href) || inside(pathname, ADMIN_LINKS.votes.href)) return "turno";
  if (inside(pathname, ADMIN_LINKS.leagues.href)) return "iscritti";
  if (inside(pathname, ADMIN_LINKS.rules.href) || pathname.endsWith("/impostazioni")) return "impostazioni";
  return gameTab(scheda ?? undefined, "riepilogo");
}

/** FantaVenti ha una pagina per scheda (giornata al posto del turno, leghe al posto degli iscritti). */
export function gameSectionHref(game: GameId, section: GameTab) {
  if (game === "fantaventi") {
    if (section === "turno") return ADMIN_LINKS.matchday.href;
    if (section === "iscritti") return ADMIN_LINKS.leagues.href;
    return section === "impostazioni" ? `${ADMIN_GAME_PAGES.fantaventi}/impostazioni` : ADMIN_GAME_PAGES.fantaventi;
  }
  return section === "riepilogo" ? ADMIN_GAME_PAGES[game] : `${ADMIN_GAME_PAGES[game]}?scheda=${section}`;
}
