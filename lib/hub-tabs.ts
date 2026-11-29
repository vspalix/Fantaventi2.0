const HUB_TABS = ["home", "live", "bacheca", "squadre", "formazione", "formazioni", "classifica", "coppa", "risultati", "pagelle", "regolamento", "lega", "gestione"] as const;

export type HubTab = (typeof HUB_TABS)[number];

export const LEAGUE_TAB_EVENT = "fv-league-tab";

export function isHubTab(value: string | undefined): value is HubTab {
  return Boolean(value && (HUB_TABS as readonly string[]).includes(value));
}

/** I link vecchi continuano a funzionare: queste schede ora stanno dentro un'altra. */
const MOVED: Partial<Record<HubTab, HubTab>> = { live: "risultati", formazioni: "squadre", gestione: "lega" };

/** La scheda da mostrare per il valore scritto nell'indirizzo; senza, la pagina della lega. */
export function hubTabOf(value: string | null | undefined): HubTab {
  const tab = value ?? undefined;
  return isHubTab(tab) ? MOVED[tab] ?? tab : "home";
}
