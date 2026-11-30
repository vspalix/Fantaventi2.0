// Il tabellone di una lega «A fasi» come lo vede chi gioca. Solo letture.
import { buildCupBracket, cupForfeits, cupSize, cupTotal, type CupMatch, type CupSlot } from "@/lib/cup";
import { awaitsStart, cupWindow, isDirectCup, type LeagueRules } from "@/lib/league-rules";
import {
  cupClock,
  cupWeeks,
  currentCupSeeds,
  isCountedWeek,
  type CupLeague,
  type CupParticipant,
  type CupWeek,
} from "@/lib/server/cup-freeze";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";
import { getLeagueDetail } from "@/lib/server/leagues";
import { withReadMemo } from "@/lib/server/read-memo";
import { readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type CupSide = {
  seed: number;
  /** `null` finché non si sa chi occupa quel posto della classifica. */
  teamId: string | null;
  name: string;
  /** Chi la allena: più squadre possono chiamarsi allo stesso modo. */
  person: string;
  /** La somma delle giornate calcolate del turno. */
  total: number | null;
  legs: (number | null)[];
};

/** Un posto del tabellone: una squadra, «tbd» se si deve ancora decidere, `null` se non gioca nessuno. */
export type CupPlace = CupSide | "tbd" | null;

export type CupViewMatch = {
  home: CupPlace;
  away: CupPlace;
  /** Il numero di classifica di chi passa. */
  winnerSeed: number | null;
  reason: CupMatch["reason"];
};

export type CupViewRound = {
  name: string;
  matchdays: number[];
  settled: boolean;
  matches: CupViewMatch[];
};

export type CupView = {
  /**
   * `off`: la lega non ha una coppa o le squadre non bastano. `preview`: solo la forma del tabellone.
   * `provisional`: com'è la classifica adesso. `fixed`: il tabellone vero.
   */
  status: "off" | "preview" | "provisional" | "fixed";
  /** Eliminazione diretta: niente classifica, l'ordine è un sorteggio. */
  direct: boolean;
  /** La coppa è cominciata: formato e giornate non si cambiano più. */
  locked: boolean;
  from: number;
  to: number;
  /** Quante squadre vanno in coppa: quelle scelte (0 = tutte) e quelle di adesso. */
  qualifiers: number;
  size: number;
  rounds: CupViewRound[];
  champion: { teamId: string; name: string; person: string } | null;
  myTeamId: string | null;
};

const OFF: CupView = { status: "off", direct: false, locked: false, from: 0, to: 0, qualifiers: 0, size: 0, rounds: [], champion: null, myTeamId: null };

/** Il tabellone di una lega. La usano la schermata della coppa e l'Albo d'oro: il calcolo è uno solo. */
export async function cupViewFor(
  admin: ReturnType<typeof createAdminSupabase>,
  league: CupLeague,
  rules: LeagueRules,
  participants: CupParticipant[],
  options: { weeks?: CupWeek[]; now?: number } = {},
): Promise<CupView> {
  const now = options.now ?? Date.now();
  const window = cupWindow(rules, { from: league.startMatchday, to: league.endMatchday });
  if (!window) return OFF;
  const weeks = options.weeks ?? await cupWeeks(admin, league);
  const clock = cupClock(window, weeks, league, now);
  const days = window.to - window.from + 1;
  const saved = rules.cup.seeds;
  const direct = isDirectCup(rules);

  let seeds: string[] = saved;
  let status: CupView["status"] = "fixed";
  if (saved.length === 0) {
    // Il sorteggio non si anticipa; la classifica invece si segue giornata per giornata.
    const ready = direct ? clock.started : weeks.some((week) => week.number < window.from && isCountedWeek(week));
    seeds = ready ? await currentCupSeeds(admin, league, rules, participants, weeks, now) : [];
    status = clock.started && clock.regularDone ? "fixed" : "provisional";
    if (seeds.length < 2) {
      // Senza classifica si mostra solo la forma: «1ª in classifica» contro «8ª».
      seeds = Array.from({ length: cupSize(rules.cup.qualifiers, participants.length, days) }, () => "");
      status = "preview";
    }
  }
  const base = {
    direct,
    // Cominciata con una squadra sola non è partita: l'admin può ancora spostarla.
    locked: saved.length > 0 || (clock.started && participants.length >= 2 && !awaitsStart(rules)),
    from: window.from,
    to: window.to,
    qualifiers: rules.cup.qualifiers,
    size: seeds.length,
    myTeamId: null,
  };
  if (seeds.length < 2) return { ...OFF, ...base };

  const members = new Set(participants.map((team) => team.fantasyTeamId));
  const settled = status === "fixed" ? weeks.filter((week) => week.number >= window.from && week.number <= window.to && isCountedWeek(week)) : [];
  const points = settled.length > 0
    ? await fantasyPointsForLeague(league.id, league.seasonId, seeds, settled)
    : new Map<string, number>();
  const weekByNumber = new Map(settled.map((week) => [week.number, week]));
  const bracket = buildCupBracket({
    // Nell'anteprima le squadre non hanno ancora un nome: basta un segnaposto distinto.
    seeds: seeds.map((teamId, index) => teamId || `posto-${index + 1}`),
    from: window.from,
    to: window.to,
    isSettled: (matchday) => weekByNumber.has(matchday),
    pointsOf: (teamId, matchday) => {
      const week = weekByNumber.get(matchday);
      if (!week) return null;
      return points.get(`${teamId}:${week.id}`) ?? rules.cup.gone[teamId]?.[String(matchday)] ?? 0;
    },
    forfeits: status === "fixed" ? cupForfeits(members, rules.cup.out) : undefined,
    drawn: direct,
  });

  const names = new Map(participants.map((team) => [team.fantasyTeamId, team.teamName]));
  const former = seeds.filter((teamId) => teamId && !names.has(teamId));
  if (former.length > 0) {
    const found = await readAllChunks(former, (ids, from, to) => admin
      .from("fantasy_teams")
      .select("id, name")
      .in("id", ids)
      .order("id")
      .range(from, to));
    if (found.error) throw new Error(found.error.message);
    for (const row of found.data) names.set(row.id as string, String(row.name));
  }
  // Di chi ha cancellato l'account non resta il nome.
  const nameOf = (teamId: string) => names.get(teamId) ?? "Squadra eliminata";
  const people = new Map(participants.map((team) => [team.fantasyTeamId, team.displayName]));
  const personOf = (teamId: string) => people.get(teamId) ?? "";
  const place = (slot: CupSlot, legs: (number | null)[]): CupPlace => {
    if (slot === null || slot === "tbd") return slot;
    const known = status !== "preview";
    return {
      seed: slot.seed,
      teamId: known ? slot.teamId : null,
      name: known ? nameOf(slot.teamId) : direct ? "Da sorteggiare" : `${slot.seed}ª in classifica`,
      person: known ? personOf(slot.teamId) : "",
      total: cupTotal(legs),
      legs,
    };
  };
  const champion = status === "fixed" ? bracket.champion : null;

  return {
    ...base,
    status,
    rounds: bracket.rounds.map((round) => ({
      name: round.name,
      matchdays: round.matchdays,
      settled: round.settled,
      matches: round.matches.map((match) => ({
        home: place(match.home, match.homeLegs),
        away: place(match.away, match.awayLegs),
        winnerSeed: match.winner?.seed ?? null,
        reason: match.reason,
      })),
    })),
    champion: champion ? { teamId: champion.teamId, name: nameOf(champion.teamId), person: personOf(champion.teamId) } : null,
  };
}

export function loadCupView(userId: string, leagueId: string): Promise<CupView> {
  return withReadMemo(async () => {
    const league = await getLeagueDetail(userId, leagueId);
    const myTeamId = league.participants.find((team) => team.userId === userId)?.fantasyTeamId ?? null;
    const view = await cupViewFor(createAdminSupabase(), league, league.rules, league.participants);
    return { ...view, myTeamId };
  });
}
