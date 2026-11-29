// La pagina «Giornata» dell'area admin: giornata da mostrare, stato delle partite e nomi degli stati.
// Solo calcoli: nessun database e nessuna rete.

const HOUR = 60 * 60 * 1000;
/** Quanto dura una partita, intervallo compreso. */
export const MATCH_LENGTH = 2 * HOUR;

/** La giornata di cui occuparsi: la prima dopo l'ultima calcolata o chiusa. */
export function pickCurrentWeek<T extends { number: number; status: string }>(weeks: T[]): T | null {
  const lastClosed = weeks.reduce((max, week) => (
    week.status === "scored" || week.status === "final" ? Math.max(max, Number(week.number)) : max
  ), 0);
  return weeks.find((week) => Number(week.number) > lastClosed) ?? weeks.at(-1) ?? null;
}

const WEEK_STATUS: Record<string, string> = {
  scheduled: "Programmata",
  open: "Formazioni aperte",
  locked: "In corso",
  scored: "Calcolata",
  final: "Chiusa",
};

/** Dopo la scadenza una giornata ancora «aperta» è in corso. */
export function weekStatusLabel(status: string, deadlinePassed: boolean) {
  if ((status === "open" || status === "scheduled") && deadlinePassed) return "In corso";
  return WEEK_STATUS[status] ?? status;
}

export type MatchHold = "none" | "postponed" | "suspended";

export type MatchState = "postponed" | "suspended" | "finished" | "played" | "live" | "upcoming";

/**
 * Le partite si segnano «finite» solo con la lettura ufficiale del mattino dopo il turno:
 * prima di allora «giocata» e «in corso» si capiscono dall'orario.
 */
export function matchState(match: { status: string; kickoffAt: string; hold: MatchHold }, now: number): MatchState {
  if (match.hold !== "none") return match.hold;
  if (match.status === "finished") return "finished";
  const elapsed = now - new Date(match.kickoffAt).getTime();
  if (elapsed >= MATCH_LENGTH) return "played";
  return elapsed >= 0 ? "live" : "upcoming";
}

export const MATCH_STATE_LABEL: Record<MatchState, string> = {
  postponed: "Rinviata",
  suspended: "Sospesa",
  finished: "Finita",
  played: "Giocata",
  live: "In corso",
  upcoming: "Da giocare",
};
