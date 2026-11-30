import { entryCredit, entryPolicy } from "@/lib/late-entry";
import { awaitsStart, hasHeadToHead, headToHeadPoints, isDirectCup, weekScoreMode, type LeagueRules, type MarketCheckpoint } from "@/lib/league-rules";
import { calendarTeams } from "@/lib/h2h";
import { fantasyPointsForLeague, leagueEntries } from "@/lib/server/league-scores";
import { reportError } from "@/lib/server/error-report";
import { getLeagueDetail } from "@/lib/server/leagues";
import { withReadMemo } from "@/lib/server/read-memo";
import { readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { CheckpointHistory } from "@/lib/types";

type Person = { fantasyTeamId: string; teamName: string };
type Week = { id: string; number: number; status: string };

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

/** Lo storico della squadra di chi guarda, per la pagina «Squadra». Controlla che sia della lega. */
export function loadMyCheckpointHistory(userId: string, leagueId: string) {
  return withReadMemo(() => buildMyCheckpointHistory(userId, leagueId));
}

async function buildMyCheckpointHistory(userId: string, leagueId: string) {
  const league = await getLeagueDetail(userId, leagueId);
  const { data, error } = await createAdminSupabase()
    .from("gameweeks")
    .select("id, number, status")
    .eq("season_id", league.seasonId)
    .gte("number", league.startMatchday)
    .lte("number", league.endMatchday)
    .order("number", { ascending: true });
  if (error) throw new Error(error.message);
  const teamId = league.participants.find((participant) => participant.userId === userId)?.fantasyTeamId ?? null;
  const history = await loadCheckpointHistory({
    leagueId: league.id,
    seasonId: league.seasonId,
    teamId,
    startMatchday: league.startMatchday,
    checkpoints: league.rules.checkpoints,
    participants: league.participants.map((participant) => ({ fantasyTeamId: participant.fantasyTeamId, teamName: participant.teamName })),
    gameweeks: (data ?? []).map((week) => ({ id: week.id as string, number: Number(week.number), status: String(week.status) })),
    rules: league.rules,
  });
  return { history, hasTeam: teamId !== null };
}

export async function loadCheckpointHistory(input: {
  leagueId: string;
  seasonId: string;
  teamId: string | null;
  startMatchday: number;
  checkpoints: MarketCheckpoint[];
  participants: Person[];
  gameweeks: Week[];
  rules: LeagueRules;
  knownPoints?: Map<string, number> | null;
}): Promise<CheckpointHistory> {
  const ordered = [...input.checkpoints].sort((left, right) => left.afterMatchday - right.afterMatchday);
  const scored = input.gameweeks.filter((week) => week.status === "scored" || week.status === "final");
  const scoredNumbers = new Set(scored.map((week) => week.number));
  const nextAfter = ordered.find((item) => !scoredNumbers.has(item.afterMatchday))?.afterMatchday ?? null;
  const done = ordered.filter((item) => scoredNumbers.has(item.afterMatchday));
  const configured = ordered.length > 0;
  if (
    !input.teamId
    || awaitsStart(input.rules)
    || done.length === 0
    || !input.participants.some((person) => person.fantasyTeamId === input.teamId)
  ) {
    return { rows: [], nextAfter, configured };
  }
  const teamId = input.teamId;

  const admin = createAdminSupabase();
  const teamIds = input.participants.map((person) => person.fantasyTeamId);
  const through = Math.max(...done.map((item) => item.afterMatchday));
  const horizon = input.gameweeks.filter((week) => week.number <= through);
  const weeks = horizon.filter((week) => week.status === "scored" || week.status === "final");
  // Punti, totali salvati, formazioni e bonus non dipendono tra loro: si leggono insieme.
  const readWeekPoints = async () => {
    if (input.knownPoints !== undefined) return input.knownPoints;
    try {
      return await fantasyPointsForLeague(input.leagueId, input.seasonId, calendarTeams(input.rules.h2h, teamIds), weeks);
    } catch (error) {
      void reportError("Lega: storico dei checkpoint", error);
      return null;
    }
  };
  const [weekPoints, totals, { entryByTeam, fielded }, playerScores] = await Promise.all([
    readWeekPoints(),
    weeks.length > 0
      ? readAllChunks(teamIds, (ids, from, to) => admin
        .from("team_gameweek_scores")
        .select("fantasy_team_id, gameweek_id, total")
        .in("fantasy_team_id", ids)
        .in("gameweek_id", weeks.map((week) => week.id))
        .order("fantasy_team_id")
        .order("gameweek_id")
        .range(from, to))
      : Promise.resolve(null),
    leagueEntries(teamIds, weeks.length > 0 ? horizon : []).catch((error: unknown) => {
      void reportError("Lega: formazioni nello storico dei checkpoint", error);
      return { entryByTeam: new Map<string, number>(), fielded: new Set<string>() };
    }),
    weeks.length > 0
      ? admin
        .from("lineup_player_scores")
        .select("gameweek_id, bonus_points, malus_points")
        .eq("fantasy_team_id", teamId)
        .in("gameweek_id", weeks.map((week) => week.id))
      : Promise.resolve(null),
  ]);

  const stored = new Map<string, number>();
  if (totals && !totals.error) {
    for (const row of totals.data) {
      stored.set(`${row.fantasy_team_id as string}:${row.gameweek_id as string}`, Number(row.total ?? 0));
    }
  }

  const marks = new Map<string, { bonus: number; malus: number }>();
  if (playerScores && !playerScores.error) {
    for (const row of playerScores.data ?? []) {
      const current = marks.get(row.gameweek_id as string) ?? { bonus: 0, malus: 0 };
      current.bonus += Number(row.bonus_points ?? 0);
      current.malus += Number(row.malus_points ?? 0);
      marks.set(row.gameweek_id as string, current);
    }
  }

  const numberById = new Map(weeks.map((week) => [week.id, week.number]));
  const fantasyOf = (teamId: string, gameweekId: string) => {
    const key = `${teamId}:${gameweekId}`;
    if (weekPoints?.has(key)) return weekPoints.get(key) ?? 0;
    return stored.get(key) ?? 0;
  };
  const modeOf = (matchday: number) => weekScoreMode(input.rules, matchday);

  return {
    nextAfter,
    configured,
    rows: done.map((checkpoint) => {
      const base = weeks.filter((week) => {
        if (week.number > checkpoint.afterMatchday) return false;
        const mode = modeOf(week.number);
        if (mode === "knockout") return false;
        return true;
      });
      const matchPoints = new Map<string, number>();
      for (const week of base) {
        if (modeOf(week.number) !== "head_to_head") continue;
        const fantasy = new Map(input.participants.map((person) => [person.fantasyTeamId, fantasyOf(person.fantasyTeamId, week.id)]));
        for (const teamId of calendarTeams(input.rules.h2h, [])) {
          const known = weekPoints?.get(`${teamId}:${week.id}`);
          if (known !== undefined && !fantasy.has(teamId)) fantasy.set(teamId, known);
        }
        const awarded = headToHeadPoints(
          input.participants.map((person) => person.fantasyTeamId),
          week.number,
          fantasy,
          input.rules.goalBands,
          input.rules.h2h,
        );
        for (const [teamId, points] of awarded) matchPoints.set(`${teamId}:${week.id}`, points);
      }
      const pointsOf = (teamId: string, gameweekId: string) => {
        const number = numberById.get(gameweekId) ?? 0;
        if (modeOf(number) === "head_to_head") return matchPoints.get(`${teamId}:${gameweekId}`) ?? 0;
        return fantasyOf(teamId, gameweekId);
      };
      const entryContext = {
        teamIds,
        entryByTeam,
        startMatchday: input.startMatchday,
        ...entryPolicy(input.rules),
      };
      const ranked = input.participants.map((person) => {
        const credit = entryCredit(entryContext, person.fantasyTeamId, base, pointsOf);
        const { entry } = credit;
        const counted = entry !== null
          ? base.filter((week) => week.number >= entry && fielded.has(`${person.fantasyTeamId}:${week.id}`))
          : base;
        const realPoints = counted.reduce((sum, week) => sum + pointsOf(person.fantasyTeamId, week.id), 0);
        const entryPoints = credit.points;
        const scored = hasHeadToHead(input.rules)
          ? counted.reduce((sum, week) => sum + fantasyOf(person.fantasyTeamId, week.id), 0)
          : 0;
        return {
          fantasyTeamId: person.fantasyTeamId,
          teamName: person.teamName,
          points: round2(realPoints + entryPoints),
          realPoints: round2(realPoints),
          fantasy: round2(scored),
        };
      }).sort((left, right) => right.points - left.points || right.fantasy - left.fantasy || right.realPoints - left.realPoints || left.teamName.localeCompare(right.teamName, "it"));
      let lastKey = "";
      let lastRank = 0;
      const mine = ranked.map((row, index) => {
        const key = `${row.points}:${row.fantasy}:${row.realPoints}`;
        const rank = key === lastKey ? lastRank : index + 1;
        lastKey = key;
        lastRank = rank;
        return { ...row, rank };
      }).find((row) => row.fantasyTeamId === teamId);
      let bonus = 0;
      let malus = 0;
      for (const week of weeks) {
        if (week.number > checkpoint.afterMatchday) continue;
        const mark = marks.get(week.id);
        if (!mark) continue;
        bonus += mark.bonus;
        malus += mark.malus;
      }
      return {
        afterMatchday: checkpoint.afterMatchday,
        points: mine?.points ?? 0,
        bonus: round2(bonus),
        malus: round2(malus),
        // Senza classifica (eliminazione diretta) non c'è una posizione da ricordare.
        rank: isDirectCup(input.rules) ? 0 : mine?.rank ?? input.participants.length,
        teams: isDirectCup(input.rules) ? 0 : input.participants.length,
      };
    }),
  };
}
