// Quale gioco si apre. Il cookie ricorda solo una preferenza del dispositivo: non dà permessi.
import { COMING_SOON, GAME_IDS, type GameId } from "@/lib/games";

export const GAME_COOKIE = "fv-game";
export type Game = GameId;

/** `visible` sono i giochi che questo utente può vedere: un cookie su un gioco nascosto si ignora. */
export function gameLanding(saved: string | undefined, visible: readonly Game[] = GAME_IDS): Game | "chooser" {
  // Un gioco «Coming soon» non si apre da solo: ci si arriva solo toccandolo nella scelta.
  const ready = visible.filter((game) => !COMING_SOON.includes(game));
  const known = ready.find((game) => game === saved);
  if (known) return known;
  // Con un solo gioco aperto non c'è nulla da scegliere.
  if (ready.length === 1) return ready[0];
  return "chooser";
}
