// Le sfide di una giornata e il calendario della propria squadra. Solo letture.
import { calendarTeams, matchdayPairing } from "@/lib/h2h";
import { hasHeadToHead, weekScoreMode, type GoalBand } from "@/lib/league-rules";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";
import { getLeagueDetail } from "@/lib/server/leagues";
import { readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type H2hSide = {
  id: string;
  name: string;
  /** I fantapunti ufficiali; `null` se la giornata non è ancora calcolata. */
  points: number | null;
};

export type H2hMyWeek = {
  number: number;
  /** `null` quando si riposa. */
  opponent: string | null;
  points: number | null;
  opponentPoints: number | null;
};

export type H2hFixtures = {
  matchday: number;
  /** La giornata mostrata è di scontri diretti. */
  duel: boolean;
  matches: { home: H2hSide; away: H2hSide }[];
  bye: { id: string; name: string } | null;
  myTeamId: string | null;
  /** Le sfide della propria squadra in tutte le giornate di scontri. */
  mine: H2hMyWeek[];
  goalBands: GoalBand[];
};

export async function loadH2hFixtures(userId: string, leagueId: string, matchday: number): Promise<H2hFixtures> {
  const league = await getLeagueDetail(userId, leagueId);
  const members = league.participants.map((team) => team.fantasyTeamId);
  const myTeamId = league.participants.find((team) => team.userId === userId)?.fantasyTeamId ?? null;
  const calendar = league.rules.h2h;
  const empty: H2hFixtures = { matchday, duel: false, matches: [], bye: null, myTeamId, mine: [], goalBands: league.rules.goalBands };
  if (!hasHeadToHead(league.rules)) return empty;

  const admin = createAdminSupabase();
  const weekQuery = await admin
    .from("gameweeks")
    .select("id, number, status")
    .eq("season_id", league.seasonId)
    .gte("number", league.startMatchday)
    .lte("number", league.endMatchday)
    .order("number", { ascending: true });
  if (weekQuery.error) throw new Error(weekQuery.error.message);
  const weeks = (weekQuery.data ?? [])
    .map((week) => ({ id: week.id as string, number: Number(week.number), settled: week.status === "scored" || week.status === "final" }))
    .filter((week) => weekScoreMode(league.rules, week.number) === "head_to_head");

  const selected = weeks.find((week) => week.number === matchday) ?? null;
  const pairing = selected ? matchdayPairing(calendar, members, selected.number) : { pairs: [], bye: null };
  const myPairings = myTeamId
    ? weeks.flatMap((week) => {
      const { pairs, bye } = matchdayPairing(calendar, members, week.number);
      if (bye === myTeamId) return [{ week, opponentId: null as string | null }];
      const pair = pairs.find((item) => item.home === myTeamId || item.away === myTeamId);
      // Chi è entrato dopo non ha sfide nelle giornate di prima.
      return pair ? [{ week, opponentId: pair.home === myTeamId ? pair.away : pair.home }] : [];
    })
    : [];

  const myOpponents = myPairings.flatMap((item) => (item.opponentId ? [item.opponentId] : []));
  const [shown, mine] = await Promise.all([
    selected?.settled
      ? fantasyPointsForLeague(leagueId, league.seasonId, pairing.pairs.flatMap((pair) => [pair.home, pair.away]), [selected])
      : Promise.resolve(new Map<string, number>()),
    myTeamId
      ? fantasyPointsForLeague(
        leagueId,
        league.seasonId,
        [...new Set([myTeamId, ...myOpponents])],
        myPairings.map((item) => item.week).filter((week) => week.settled),
      )
      : Promise.resolve(new Map<string, number>()),
  ]);
  const pointsOf = (source: Map<string, number>, teamId: string, week: { id: string; number: number; settled: boolean }) => (
    week.settled ? source.get(`${teamId}:${week.id}`) ?? calendar.gone[teamId]?.[String(week.number)] ?? 0 : null
  );

  const names = new Map(league.participants.map((team) => [team.fantasyTeamId, team.teamName]));
  const former = calendarTeams(calendar, members).filter((teamId) => !names.has(teamId));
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

  return {
    ...empty,
    duel: Boolean(selected),
    matches: selected ? pairing.pairs.map((pair) => ({
      home: { id: pair.home, name: nameOf(pair.home), points: pointsOf(shown, pair.home, selected) },
      away: { id: pair.away, name: nameOf(pair.away), points: pointsOf(shown, pair.away, selected) },
    })) : [],
    bye: pairing.bye ? { id: pairing.bye, name: nameOf(pairing.bye) } : null,
    mine: myPairings.map((item) => ({
      number: item.week.number,
      opponent: item.opponentId ? nameOf(item.opponentId) : null,
      points: myTeamId ? pointsOf(mine, myTeamId, item.week) : null,
      opponentPoints: item.opponentId ? pointsOf(mine, item.opponentId, item.week) : null,
    })),
  };
}
