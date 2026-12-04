// I risultati in diretta dalla pagina di Sky: solo per quello che si vede. Non eliminano nessuno,
// il verdetto resta sui risultati ufficiali. Qui niente rete né database.
import type { Snapshot, TurnMatch } from "./engine";

export type SkyScore = {
  round: number;
  /** Nomi di Sky in minuscolo, uguali ai codici dei club. */
  home: string;
  away: string;
  goals: [number, number];
  state: "playing" | "halftime" | "finished";
};

const STATES: Record<string, SkyScore["state"]> = {
  FirstHalf: "playing",
  SecondHalf: "playing",
  Live: "playing",
  HalfTime: "halftime",
  FullTime: "finished",
  FullTime90: "finished",
};

type SkySide = { name?: unknown; goal?: unknown };
type SkyData = {
  competitionMatchList?: {
    round?: unknown;
    matchDayList?: { matchList?: { status?: unknown; home?: SkySide; away?: SkySide }[] }[];
  }[];
};

const side = (team: SkySide | undefined) => (typeof team?.name === "string" ? team.name.trim().toLowerCase() : "");
const goal = (team: SkySide | undefined) => (Number.isInteger(team?.goal) && (team!.goal as number) >= 0 ? team!.goal as number : null);

/** Le partite cominciate, in corso o finite. Il resto (da giocare, rinviate, sospese) si ignora. */
export function parseSkyScores(html: string): SkyScore[] {
  const blocks = html.matchAll(/<script type="application\/json" data-props="true">([\s\S]*?)<\/script>/g);
  for (const [, text] of blocks) {
    if (!text.includes("\"competitionMatchList\"")) continue;
    try {
      const rounds = (JSON.parse(text) as SkyData).competitionMatchList ?? [];
      return rounds.flatMap((round) => (round.matchDayList ?? []).flatMap((day) => (day.matchList ?? []).flatMap((match) => {
        const state = typeof match.status === "string" ? STATES[match.status] : undefined;
        const home = goal(match.home);
        const away = goal(match.away);
        if (!state || !Number.isInteger(round.round) || home === null || away === null) return [];
        return [{ round: round.round as number, home: side(match.home), away: side(match.away), goals: [home, away] as [number, number], state }];
      })));
    } catch {
      return [];
    }
  }
  return [];
}

/** I turni veri chiusi e non ancora giudicati, con almeno una partita cominciata e senza risultato ufficiale. */
export function skyTurns(snapshot: Snapshot, now: number) {
  if (snapshot.tournament.isTest || snapshot.tournament.status !== "open") return [];
  return snapshot.turns.filter((turn) =>
    turn.settledAt === null
    && (turn.lockedAt !== null || now >= turn.deadlineAt)
    && turn.matches.some((match) => !match.finished && !match.held && match.kickoffAt !== null && match.kickoffAt <= now));
}

export function withSkyScores(snapshot: Snapshot, scores: readonly SkyScore[], now: number): Snapshot {
  const open = new Set(skyTurns(snapshot, now).map((turn) => turn.id));
  if (open.size === 0 || scores.length === 0) return snapshot;
  const codes = new Map(snapshot.clubs.map((club) => [club.id, club.code.toLowerCase()]));
  const byKey = new Map(scores.map((score) => [`${score.round}:${score.home}:${score.away}`, score]));

  const patched = (match: TurnMatch, round: number): TurnMatch => {
    if (match.finished || match.held || match.kickoffAt === null || match.kickoffAt > now) return match;
    const score = byKey.get(`${round}:${codes.get(match.homeClubId)}:${codes.get(match.awayClubId)}`);
    if (!score) return match;
    return score.state === "finished"
      ? { ...match, live: score.goals, playing: null }
      : { ...match, playing: { goals: score.goals, halfTime: score.state === "halftime" } };
  };

  return {
    ...snapshot,
    turns: snapshot.turns.map((turn) => (open.has(turn.id) && turn.matchday !== null
      ? { ...turn, matches: turn.matches.map((match) => patched(match, turn.matchday!)) }
      : turn)),
  };
}
