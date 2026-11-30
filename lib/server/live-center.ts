import { isPolitical, projectLiveScore, type LineupSlotInput, type PlayerStat } from "@/lib/engine/calculator";
import { captainDoubleLines, eventLines } from "@/lib/engine/score-audit";
import { eventsFromLines, type CompactPlayer } from "@/lib/lineups/compact-sheet";
import { lateEntryOf, entryPolicy, weekGain } from "@/lib/late-entry";
import { AVERAGE_RIVAL, calendarTeams } from "@/lib/h2h";
import { awaitsStart, averageRival, fantapuntiToGoals, hasHeadToHead, headToHeadPairings, headToHeadPoints, inLeagueRange, weekScoreMode } from "@/lib/league-rules";
import { pitchEvents } from "@/lib/engagement/live-board";
import { teamWeekPoints } from "@/lib/office-lineup";
import { fantasyPointsForLeague, leagueEntries, waitingEntries } from "@/lib/server/league-scores";
import { definitionForLeague } from "@/lib/server/league-settings";
import { previewProvisional } from "@/lib/server/live-score";
import { reportError } from "@/lib/server/error-report";
import { withReadMemo } from "@/lib/server/read-memo";
import { readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { LeagueDetail } from "@/lib/types";
import type { PlayerRole } from "@/lib/types";

type LiveCard = {
  id: string;
  name: string;
  role: PlayerRole;
  voto: number | null;
  bonus: number;
  malus: number;
  events: CompactPlayer["events"];
  /** Partita rinviata o sospesa. */
  held: boolean;
};

export type LiveCenter = {
  phase: "live" | "countdown" | "none";
  gameweekNumber: number | null;
  gameweekId: string | null;
  mode: "sum" | "head_to_head" | "knockout";
  checkedAt: string;
  mine: {
    teamName: string;
    total: number;
    /** Formazione d'ufficio: non salvata in tempo, vale quella che registrerà il calcolo. */
    office?: boolean;
    starters: LiveCard[];
    bench: LiveCard[];
  } | null;
  opponent: { teamName: string; total: number; goalsFor: number; goalsAgainst: number } | null;
  table: { teamName: string; points: number; live: number }[];
  events: { playerName: string; teamName: string; label: string }[];
};

export function loadLiveCenter(league: LeagueDetail, userId: string, now = new Date()): Promise<LiveCenter> {
  return withReadMemo(() => buildLiveCenter(league, userId, now));
}

async function buildLiveCenter(league: LeagueDetail, userId: string, now: Date): Promise<LiveCenter> {
  const empty: LiveCenter = {
    phase: "none",
    gameweekNumber: null,
    gameweekId: null,
    mode: "sum",
    checkedAt: now.toISOString(),
    mine: null,
    opponent: null,
    table: [],
    events: [],
  };
  if (awaitsStart(league.rules)) return empty;
  const admin = createAdminSupabase();
  const weeks = await admin
    .from("gameweeks")
    .select("id, number, status, deadline_at")
    .eq("season_id", league.seasonId)
    .order("number");
  if (weeks.error) throw new Error(weeks.error.message);
  const range = { from: league.startMatchday, to: league.endMatchday };
  const rows = (weeks.data ?? []).filter((row) => inLeagueRange(range, Number(row.number)));
  const liveWeek = [...rows].reverse().find((row) => row.status === "open" || row.status === "locked")
    ?? rows.find((row) => row.status === "scheduled");
  if (!liveWeek) return empty;
  const number = Number(liveWeek.number);
  const mode = weekScoreMode(league.rules, number);
  const phase = liveWeek.status === "scheduled" ? "countdown" : "live";
  const teamIds = league.participants.map((participant) => participant.fantasyTeamId);
  // Le squadre della lega più quelle uscite che restano avversarie nelle giornate già iniziate.
  const duelists = calendarTeams(league.rules.h2h, teamIds);
  const readPreview = async () => {
    try {
      return await previewProvisional(liveWeek.id as string, now, duelists);
    } catch (error) {
      void reportError("Lega: centro partite, punteggi in diretta", error);
      return null;
    }
  };
  const names = new Map(league.participants.map((participant) => [participant.fantasyTeamId, participant.teamName]));
  const closed = rows
    .filter((row) => (row.status === "scored" || row.status === "final") && Number(row.number) < number && weekScoreMode(league.rules, Number(row.number)) !== "knockout")
    .map((row) => ({ id: row.id as string, number: Number(row.number) }));
  const base = new Map<string, number>();
  // Negli scontri, a parità di punti passa davanti chi ha più fantapunti.
  const scoredFantasy = new Map<string, number>();
  const duelLeague = hasHeadToHead(league.rules);
  const addClosedWeeks = async () => {
    if (closed.length === 0) return;
    try {
      const [points, entries] = await Promise.all([
        fantasyPointsForLeague(league.id, league.seasonId, duelists, closed),
        // Chi aspetta di schierare si sa solo dopo aver letto chi ha già schierato.
        leagueEntries(teamIds, rows.map((row) => ({ id: row.id as string, number: Number(row.number) }))).then(async (found) => ({
          ...found,
          waiting: await waitingEntries(
            teamIds,
            found.entryByTeam,
            rows.map((row) => ({ number: Number(row.number), deadlineAt: row.deadline_at as string })),
            league.startMatchday,
            now.getTime(),
          ),
        })),
      ]);
      // Stessi punti della classifica di lega: media per chi è entrato in corsa, punti partita negli scontri.
      const entryContext = {
        teamIds,
        entryByTeam: entries.entryByTeam,
        startMatchday: league.startMatchday,
        ...entryPolicy(league.rules),
        waiting: entries.waiting,
      };
      for (const week of closed) {
        const fantasy = new Map(teamIds.map((teamId) => [teamId, points.get(`${teamId}:${week.id}`) ?? 0]));
        for (const teamId of duelists) {
          const known = points.get(`${teamId}:${week.id}`);
          if (known !== undefined) fantasy.set(teamId, known);
        }
        const awarded = weekScoreMode(league.rules, week.number) === "head_to_head"
          ? headToHeadPoints(teamIds, week.number, fantasy, league.rules.goalBands, league.rules.h2h)
          : fantasy;
        for (const teamId of teamIds) {
          const gained = weekGain(entryContext, entries.fielded, teamId, week, (id) => awarded.get(id) ?? 0);
          base.set(teamId, (base.get(teamId) ?? 0) + gained);
          const entry = lateEntryOf(entryContext, teamId);
          if (duelLeague && (entry === null || (week.number >= entry && entries.fielded.has(`${teamId}:${week.id}`)))) {
            scoredFantasy.set(teamId, (scoredFantasy.get(teamId) ?? 0) + (fantasy.get(teamId) ?? 0));
          }
        }
      }
    } catch (error) {
      void reportError("Lega: centro partite, classifica", error);
      // La classifica live resta sulla giornata in corso.
    }
  };
  // Voti della giornata e punti delle giornate chiuse si leggono insieme.
  const [preview] = await Promise.all([readPreview(), addClosedWeeks()]);
  if (!preview) {
    return { ...empty, phase, gameweekNumber: number, gameweekId: liveWeek.id as string, mode };
  }
  const stats = preview.stats;
  const { definition, rules } = await definitionForLeague(admin, league.id, preview.definition, preview.gameweekNumber);
  const playing = preview.lineups.filter((lineup) => duelists.includes(lineup.fantasyTeamId));
  const leagueLineups = playing.filter((lineup) => teamIds.includes(lineup.fantasyTeamId));
  const scores = new Map(playing.map((lineup) => [
    lineup.fantasyTeamId,
    projectLiveScore(lineup.fantasyTeamId, liveWeek.id as string, lineup.slots, stats, definition),
  ]));
  const office = new Set(leagueLineups.filter((lineup) => lineup.office).map((lineup) => lineup.fantasyTeamId));
  // Dopo la chiusura valgono le regole del calcolo finale per chi non ha salvato (penalità comprese).
  const closedAt = Date.parse(String(liveWeek.deadline_at ?? ""));
  const deadlinePassed = liveWeek.status === "locked" || (Number.isFinite(closedAt) && closedAt <= now.getTime());
  const livePoints = new Map<string, number>();
  for (const teamId of teamIds) {
    const points = scores.get(teamId)?.total ?? null;
    const counted = deadlinePassed ? teamWeekPoints(rules, { points, office: office.has(teamId) }) : points;
    if (counted !== null) livePoints.set(teamId, counted);
  }
  for (const teamId of duelists) {
    const points = scores.get(teamId)?.total;
    if (!teamIds.includes(teamId) && points !== undefined) livePoints.set(teamId, points);
  }
  const weekPoints = new Map<string, number>();
  if (mode === "sum") {
    for (const teamId of teamIds) weekPoints.set(teamId, livePoints.get(teamId) ?? 0);
  } else if (mode === "head_to_head") {
    for (const [teamId, awarded] of headToHeadPoints(teamIds, number, livePoints, league.rules.goalBands, league.rules.h2h)) {
      weekPoints.set(teamId, awarded);
    }
  }
  const tieBreak = (teamId: string) => round2(
    (scoredFantasy.get(teamId) ?? 0) + (duelLeague && mode !== "knockout" && phase !== "countdown" ? livePoints.get(teamId) ?? 0 : 0),
  );
  const table = teamIds
    .map((teamId) => ({
      teamId,
      teamName: names.get(teamId) ?? "Squadra",
      // Prima dell'inizio la giornata non assegna ancora punti (negli scontri lo 0-0 ne darebbe uno).
      points: round2((base.get(teamId) ?? 0) + (mode === "knockout" || phase === "countdown" ? 0 : weekPoints.get(teamId) ?? 0)),
      live: round2(livePoints.get(teamId) ?? 0),
    }))
    .sort((left, right) => right.points - left.points
      || tieBreak(right.teamId) - tieBreak(left.teamId)
      || left.teamName.localeCompare(right.teamName, "it"))
    .map(({ teamName, points, live }) => ({ teamName, points, live }));

  const playerIds = [...new Set(leagueLineups.flatMap((lineup) => lineup.slots.map((slot) => slot.playerId)))];
  const people = await readAllChunks(playerIds, (ids, from, to) => admin
    .from("players")
    .select("id, full_name")
    .in("id", ids)
    .order("id")
    .range(from, to));
  if (people.error) throw new Error(people.error.message);
  const playerName = new Map(people.data.map((row) => [row.id as string, row.full_name as string]));

  const viewerId = league.participants.find((participant) => participant.userId === userId)?.fantasyTeamId
    ?? leagueLineups[0]?.fantasyTeamId;
  const viewer = viewerId ? leagueLineups.find((lineup) => lineup.fantasyTeamId === viewerId) : undefined;
  const viewerScore = viewerId ? scores.get(viewerId) : undefined;
  // Il ruolo viene dalla rosa: chi non ha ancora un voto non è per forza un centrocampista.
  const cardOf = ({ playerId, role: listed }: LineupSlotInput, starter: boolean) => {
    const player = viewerScore?.players.find((item) => item.playerId === playerId);
    const stat = stats.get(playerId);
    const role = listed ?? player?.role ?? stat?.role ?? "MID";
    const political = isPolitical(stat, definition);
    return {
      id: playerId,
      name: playerName.get(playerId) ?? "Calciatore",
      role,
      events: eventsFromLines([...eventLines(stat, role, definition, political), ...captainDoubleLines(starter ? player : undefined)]),
      held: Boolean(stat?.postponed) && stat?.voto == null,
      voto: starter ? player?.voto ?? stat?.voto ?? null : political ? 6 : stat?.voto ?? null,
      bonus: starter ? player?.bonusPoints ?? 0 : 0,
      malus: starter ? (player?.malusPoints ?? 0) * (player?.malusFactor ?? 1) : 0,
    };
  };
  const mine = viewer ? {
    teamName: names.get(viewer.fantasyTeamId) ?? "La tua squadra",
    total: round2(livePoints.get(viewer.fantasyTeamId) ?? viewerScore?.total ?? 0),
    office: office.has(viewer.fantasyTeamId),
    starters: viewer.slots.filter((slot) => slot.benchOrder == null).map((slot) => cardOf(slot, true)),
    bench: viewer.slots.filter((slot) => slot.benchOrder != null).sort((left, right) => (left.benchOrder ?? 0) - (right.benchOrder ?? 0)).map((slot) => cardOf(slot, false)),
  } : null;

  let opponent: LiveCenter["opponent"] = null;
  // In coppa le sfide stanno nel tabellone: qui lo scontro c'è solo nelle giornate a scontri diretti.
  if (mode === "head_to_head" && viewerId) {
    const { pairs, alone } = headToHeadPairings(teamIds, number, league.rules.h2h);
    const pair = pairs.find((item) => item.home === viewerId || item.away === viewerId);
    const other = pair ? (pair.home === viewerId ? pair.away : pair.home) : null;
    // Chi non ha un avversario sfida la media delle altre squadre.
    const average = alone.includes(viewerId)
      ? averageRival(viewerId, teamIds, number, livePoints, league.rules.h2h)
      : null;
    if (other !== null || average !== null) {
      const mineTotal = livePoints.get(viewerId) ?? 0;
      const otherTotal = other !== null ? livePoints.get(other) ?? 0 : average ?? 0;
      // Senza soglie gol il risultato dello scontro sono i fantapunti.
      const shown = (points: number) => (
        league.rules.goalBands.length > 0 ? fantapuntiToGoals(points, league.rules.goalBands) : round2(points)
      );
      opponent = {
        teamName: other !== null ? names.get(other) ?? "Avversario" : AVERAGE_RIVAL,
        total: round2(otherTotal),
        goalsFor: shown(mineTotal),
        goalsAgainst: shown(otherTotal),
      };
    }
  }

  const eventRows = leagueLineups.flatMap((lineup) => lineup.slots.filter((slot) => slot.benchOrder == null).map((slot) => ({
    playerId: slot.playerId,
    playerName: playerName.get(slot.playerId) ?? "Calciatore",
    teamName: names.get(lineup.fantasyTeamId) ?? "Squadra",
    stat: stats.get(slot.playerId) ?? emptyStat(slot.playerId),
  })));

  return {
    phase,
    gameweekNumber: number,
    gameweekId: liveWeek.id as string,
    mode,
    checkedAt: now.toISOString(),
    mine,
    opponent,
    table,
    events: pitchEvents(eventRows).map((event) => ({
      playerName: event.playerName,
      teamName: event.teamName,
      label: event.label,
    })),
  };
}

function emptyStat(playerId: string): PlayerStat {
  return { playerId, role: "MID", voto: null };
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
