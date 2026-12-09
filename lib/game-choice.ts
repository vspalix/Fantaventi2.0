// Quale gioco si apre. Il cookie ricorda solo una preferenza del dispositivo: non dà permessi.
export const GAME_COOKIE = "fv-game";
export type Game = "fantaventi" | "survivor";

/** `visible` sono i giochi che questo utente può vedere: un cookie su un gioco nascosto si ignora. */
export function gameLanding(saved: string | undefined, visible: readonly Game[] = ["fantaventi", "survivor"]): Game | "chooser" {
  if ((saved === "fantaventi" || saved === "survivor") && visible.includes(saved)) return saved;
  // Con un solo gioco visibile non c'è nulla da scegliere.
  if (visible.length === 1) return visible[0];
  return "chooser";
}
