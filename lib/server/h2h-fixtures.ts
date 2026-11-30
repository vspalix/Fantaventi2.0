// Le sfide di una giornata e il calendario della propria squadra. Solo letture.
import { AVERAGE_RIVAL, calendarTeams, matchdayPairing, teamsOfMatchday } from "@/lib/h2h";
import { awaitsStart, averageRival, hasHeadToHead, weekScoreMode, type GoalBand } from "@/lib/league-rules";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";
import { getLeagueDetail } from "@/lib/server/leagues";
import { early } from "@/lib/server/early";
import { withReadMemo } from "@/lib/server/read-memo";
import { readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type H2hSide = {
  id: string;
  name: string;
  /** I fantapunti ufficiali; `null` se la giornata non è ancora calcolata. */
  points: number | null;
};

export type H2hAlone = {
  team: H2hSide;
  /** Sfida la media della giornata; `false` nelle vecchie giornate, dove il riposo vale 3 punti. */
  versusAverage: boolean;
  /** La media da battere; `null` finché la giornata non è calcolata. */
  average: number | null;
  /** Le altre squadre della giornata, per la media in diretta. */
  others: string[];
};

export type H2hMyWeek = {
  number: number;
  /** `null` quando si riposa (solo nelle vecchie giornate). */
  opponent: string | null;
  points: number | null;
  opponentPoints: number | null;
};

export type H2hFixtures = {
  matchday: number;
  /** Il campionato aspetta ancora il via dell'admin. */
  pending: boolean;
  /** La giornata mostrata è di scontri diretti. */
  duel: boolean;
  matches: { home: H2hSide; away: H2hSide }[];
  /** Chi in questa giornata non ha un avversario. */
  alone: H2hAlone[];
  myTeamId: string | null;
  /** Le sfide della propria squadra in tutte le giornate di scontri. */
  mine: H2hMyWeek[];
  goalBands: GoalBand[];
};

export function loadH2hFixtures(userId: string, leagueId: string, matchday: number): Promise<H2hFixtures> {
  return withReadMemo(() => buildH2hFixtures(userId, leagueId, matchday));
}

async function buildH2hFixtures(userId: string, leagueId: string, matchday: number): Promise<H2hFixtures> {
  const league = await getLeagueDetail(userId, leagueId);
  const members = league.participants.map((team) => team.fantasyTeamId);
  const myTeamId = league.participants.find((team) => team.userId === userId)?.fantasyTeamId ?? null;
  const calendar = league.rules.h2h;
  const empty: H2hFixtures = { matchday, pending: awaitsStart(league.rules), duel: false, matches: [], alone: [], myTeamId, mine: [], goalBands: league.rules.goalBands };
  if (!hasHeadToHead(league.rules) || empty.pending) return empty;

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
  const pairing = selected ? matchdayPairing(calendar, members, selected.number) : { pairs: [], alone: [] };
  const present = selected ? teamsOfMatchday(calendar, members, selected.number) : [];
  const myPairings = myTeamId
    ? weeks.flatMap((week) => {
      const { pairs, alone } = matchdayPairing(calendar, members, week.number);
      if (alone.includes(myTeamId)) {
        return [{ week, opponentId: null as string | null, versusAverage: week.number >= calendar.since }];
      }
      const pair = pairs.find((item) => item.home === myTeamId || item.away === myTeamId);
      // Chi è entrato dopo non ha sfide nelle giornate di prima.
      return pair ? [{ week, opponentId: pair.home === myTeamId ? pair.away : pair.home, versusAverage: false }] : [];
    })
    : [];

  const myOpponents = myPairings.flatMap((item) => (item.opponentId ? [item.opponentId] : []));
  // Per la media servono i punti di tutte le squadre di quelle giornate.
  const averageWeeks = myPairings.flatMap((item) => (item.versusAverage && item.week.settled ? [item.week] : []));
  const averageTeams = [...new Set(averageWeeks.flatMap((week) => teamsOfMatchday(calendar, members, week.number)))];
  // I nomi di chi è uscito si leggono intanto che si fanno i conti.
  const names = new Map(league.participants.map((team) => [team.fantasyTeamId, team.teamName]));
  const former = calendarTeams(calendar, members).filter((teamId) => !names.has(teamId));
  const formerRead = former.length > 0
    ? early(readAllChunks(former, (ids, from, to) => admin
      .from("fantasy_teams")
      .select("id, name")
      .in("id", ids)
      .order("id")
      .range(from, to)))
    : null;
  const [shown, mine, everyone] = await Promise.all([
    selected?.settled
      ? fantasyPointsForLeague(
        leagueId,
        league.seasonId,
        pairing.alone.length > 0 ? present : pairing.pairs.flatMap((pair) => [pair.home, pair.away]),
        [selected],
      )
      : Promise.resolve(new Map<string, number>()),
    myTeamId
      ? fantasyPointsForLeague(
        leagueId,
        league.seasonId,
        [...new Set([myTeamId, ...myOpponents])],
        myPairings.map((item) => item.week).filter((week) => week.settled),
      )
      : Promise.resolve(new Map<string, number>()),
    averageWeeks.length > 0
      ? fantasyPointsForLeague(leagueId, league.seasonId, averageTeams, averageWeeks)
      : Promise.resolve(new Map<string, number>()),
  ]);
  const pointsOf = (source: Map<string, number>, teamId: string, week: { id: string; number: number; settled: boolean }) => (
    week.settled ? source.get(`${teamId}:${week.id}`) ?? calendar.gone[teamId]?.[String(week.number)] ?? 0 : null
  );
  const averageOf = (source: Map<string, number>, teamId: string, week: { id: string; number: number; settled: boolean }) => {
    if (!week.settled) return null;
    const byTeam = new Map(teamsOfMatchday(calendar, members, week.number).flatMap((id) => {
      const points = source.get(`${id}:${week.id}`);
      return points === undefined ? [] : [[id, points] as [string, number]];
    }));
    return averageRival(teamId, members, week.number, byTeam, calendar);
  };

  if (formerRead) {
    const found = await formerRead;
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
    alone: selected ? pairing.alone.map((teamId) => ({
      team: { id: teamId, name: nameOf(teamId), points: pointsOf(shown, teamId, selected) },
      versusAverage: selected.number >= calendar.since,
      average: averageOf(shown, teamId, selected),
      others: present.filter((other) => other !== teamId),
    })) : [],
    mine: myPairings.map((item) => ({
      number: item.week.number,
      opponent: item.opponentId ? nameOf(item.opponentId) : item.versusAverage ? AVERAGE_RIVAL : null,
      points: myTeamId ? pointsOf(mine, myTeamId, item.week) : null,
      opponentPoints: item.opponentId
        ? pointsOf(mine, item.opponentId, item.week)
        : item.versusAverage && myTeamId ? averageOf(everyone, myTeamId, item.week) : null,
    })),
  };
}
