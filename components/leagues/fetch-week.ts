import { remember } from "@/lib/client-memory";
import type { LeagueHubData, OpponentLineup } from "@/lib/types";

/** Una giornata come la mostrano i Risultati. */
export type CalendarWeek = {
  selectedGameweekId: string;
  number: number;
  opponents: OpponentLineup[];
  awaiting?: boolean;
  partial: LeagueHubData["partial"];
  selectedFixtures: LeagueHubData["home"]["selectedFixtures"];
};

export function weekAddress(leagueId: string, gameweekId: string) {
  return `/api/leagues/${leagueId}/hub?gameweek=${gameweekId}&view=calendar`;
}

const flying = new Map<string, Promise<CalendarWeek>>();

/** Chiede una giornata e la tiene a mente. Chi la chiede mentre è in arrivo aspetta la stessa risposta. */
export function fetchWeek(leagueId: string, gameweekId: string) {
  const address = weekAddress(leagueId, gameweekId);
  let request = flying.get(address);
  if (!request) {
    request = (async () => {
      const response = await fetch(address);
      const body = await response.json() as { calendar?: CalendarWeek; error?: string };
      if (!response.ok || !body.calendar) throw new Error(body.error ?? "Giornata non disponibile.");
      remember(address, body.calendar);
      return body.calendar;
    })().finally(() => flying.delete(address));
    flying.set(address, request);
  }
  return request;
}
