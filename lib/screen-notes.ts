// Scritte delle schermate che dipendono dalla giornata o dall'avere una lega.
// Stanno qui, senza React, così le verifiche possono provarle.
import { hasHeadToHead, type LeagueRules } from "@/lib/league-rules";
import type { LeagueHubData } from "@/lib/types";

/** La nota accanto alla giornata nel menu dei Risultati: «in corso» solo se è davvero cominciata. */
export function roundNote(isFocus: boolean, phase: LeagueHubData["home"]["phase"]) {
  if (!isFocus) return "";
  if (phase === "live") return " · in corso";
  return phase === "countdown" ? " · prossima" : "";
}

/** La prima giornata che conta in classifica: l'inizio della lega, o il via del campionato se è venuto dopo. */
export function firstCountedMatchday(startMatchday: number, rules: Pick<LeagueRules, "phases" | "h2h">) {
  const started = hasHeadToHead(rules) ? rules.h2h.started?.matchday ?? 0 : 0;
  return Math.max(startMatchday, started);
}

/** Oltre queste righe la classifica non sta in una schermata: servono la ricerca e la propria riga in alto. */
export function isLongBoard(teams: number) {
  return teams > 10;
}

/** Le voci della barra in basso che senza una lega portano alla pagina «Leghe». */
const NEEDS_LEAGUE = {
  formazione: "La formazione si fa dentro una lega",
  risultati: "I risultati si vedono dentro una lega",
  classifica: "La classifica si vede dentro una lega",
} as const;

export type LeagueTabWanted = keyof typeof NEEDS_LEAGUE;

export function leagueTabWanted(value: unknown): LeagueTabWanted | null {
  return typeof value === "string" && Object.hasOwn(NEEDS_LEAGUE, value) ? value as LeagueTabWanted : null;
}

export function needsLeagueTitle(tab: LeagueTabWanted) {
  return NEEDS_LEAGUE[tab];
}
