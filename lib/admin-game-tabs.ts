// Le schede delle pagine dei giochi. Fuori dal file del browser: le legge anche il server.
export const GAME_TABS = [
  { id: "riepilogo", label: "Riepilogo" },
  { id: "turno", label: "Turno" },
  { id: "iscritti", label: "Iscritti" },
  { id: "impostazioni", label: "Impostazioni" },
] as const;

export type GameTab = (typeof GAME_TABS)[number]["id"];

/** La scheda scritta nell'indirizzo, o la prima. */
export function gameTab(value: unknown, fallback: GameTab = "riepilogo"): GameTab {
  return GAME_TABS.find((tab) => tab.id === value)?.id ?? fallback;
}
