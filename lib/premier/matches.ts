// Il calendario di Premier dalla pagina di Sky: partite, orari, risultati. Niente rete né database.
import { PREMIER_CLUBS } from "./clubs";

export type PremierFixture = {
  matchday: number;
  home: string;
  away: string;
  kickoffAt: number;
  finished: boolean;
  goals: [number, number] | null;
  /** Rinviata, sospesa o spostata fuori dalla sua giornata. */
  held: boolean;
};

/** Oltre questa distanza dal resto della giornata la partita è stata spostata: non si può scegliere. */
const MOVED_AFTER = 6 * 86_400_000;
const FINISHED = new Set(["FullTime", "FullTime90"]);
const HELD = new Set(["Postponed", "Cancelled", "Suspended", "Abandoned"]);
const CODES = new Set(PREMIER_CLUBS.map((club) => club.code));

type Side = { name?: unknown; goal?: unknown };
type Data = {
  competitionMatchList?: {
    round?: unknown;
    matchDayList?: { matchList?: { status?: unknown; date?: unknown; home?: Side; away?: Side }[] }[];
  }[];
};

const code = (side: Side | undefined) => (typeof side?.name === "string" ? side.name.trim().toLowerCase() : "");
const goal = (side: Side | undefined) => (Number.isInteger(side?.goal) && (side!.goal as number) >= 0 ? side!.goal as number : null);

function median(values: number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Tutte le partite della pagina. Una squadra sconosciuta è un errore: meglio fermarsi che saltarla. */
export function parsePremier(html: string): PremierFixture[] {
  const blocks = html.matchAll(/<script type="application\/json" data-props="true">([\s\S]*?)<\/script>/g);
  for (const [, text] of blocks) {
    if (!text.includes("\"competitionMatchList\"")) continue;
    const rounds = (JSON.parse(text) as Data).competitionMatchList ?? [];
    return rounds.flatMap((round) => {
      const matchday = round.round;
      if (typeof matchday !== "number" || !Number.isInteger(matchday) || matchday < 1) return [];
      const found = (round.matchDayList ?? []).flatMap((day) => (day.matchList ?? []).flatMap((match) => {
        const kickoffAt = typeof match.date === "string" ? Date.parse(match.date) : Number.NaN;
        const home = code(match.home);
        const away = code(match.away);
        if (!home || !away || Number.isNaN(kickoffAt)) return [];
        const unknown = [home, away].find((item) => !CODES.has(item));
        if (unknown) throw new Error(`Squadra di Premier sconosciuta: ${unknown}.`);
        const status = typeof match.status === "string" ? match.status : "";
        const homeGoals = goal(match.home);
        const awayGoals = goal(match.away);
        const finished = FINISHED.has(status) && homeGoals !== null && awayGoals !== null;
        return [{ matchday, home, away, kickoffAt, finished, goals: finished ? [homeGoals!, awayGoals!] as [number, number] : null, held: HELD.has(status) }];
      }));
      const centre = median(found.map((match) => match.kickoffAt));
      return found.map((match) => ({ ...match, held: match.held || Math.abs(match.kickoffAt - centre) > MOVED_AFTER }));
    });
  }
  return [];
}
