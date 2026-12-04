// Quale gioco si apre. Il cookie ricorda solo una preferenza del dispositivo: non dà permessi.
export const GAME_COOKIE = "fv-game";
export type Game = "fantaventi" | "survivor";

export function gameLanding(saved: string | undefined): Game | "chooser" {
  if (saved === "fantaventi" || saved === "survivor") return saved;
  return "chooser";
}
