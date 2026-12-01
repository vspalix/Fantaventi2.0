import { attachAvailability } from "@/lib/server/availability";
import { getCurrentSeason, loadCatalog } from "@/lib/server/catalog";
import { getLeagueDetail, leagueFrame } from "@/lib/server/leagues";
import { loadCheckpointHistory } from "@/lib/server/checkpoint-history";
import { filedPlayerScore, liveFormula, projectLiveScore, type LineupSlotInput, isPolitical } from "@/lib/engine/calculator";
import { carryLineup, lineupSaveIssue } from "@/lib/formations";
import { captainDoubleLines, eventLines } from "@/lib/engine/score-audit";
import { eventsFromLines } from "@/lib/lineups/compact-sheet";
import { awaitsStart, hasHeadToHead, headToHeadPoints, weekScoreMode, type LeaguePhase, type LeagueRules } from "@/lib/league-rules";
import { calendarTeams } from "@/lib/h2h";
import { teamWeekPoints } from "@/lib/office-lineup";
import { entryCredit, entryPolicy } from "@/lib/late-entry";
import { fantasyPointsForLeague, leagueEntries, waitingEntries, type ScoreParts } from "@/lib/server/league-scores";
import { BASIC_SLOT_COLUMNS, MISSING_BENCH, SLOT_COLUMNS, slotsInOrder, type EmbeddedSlots } from "@/lib/server/lineup-rows";
import { readAllChunks } from "@/lib/server/read-all";
import { definitionForLeague, readLeagueSettings } from "@/lib/server/league-settings";
import { previewProvisional } from "@/lib/server/live-score";
import { isSettledGameweek } from "@/lib/server/match-window";
import { loadWeekMatchState, weekUnderway } from "@/lib/server/roster";
import { reportError } from "@/lib/server/error-report";
import { early } from "@/lib/server/early";
import { withReadMemo } from "@/lib/server/read-memo";
import { LINEUP_LOCK_CODES, submitLineupSerialized } from "@/lib/server/lineup-submit";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type {
  CatalogPlayer,
  HubFixture,
  LeagueHubData,
  LeagueSquad,
  LiveLineupSheet,
  LivePlayerRow,
  LineupPick,
  LineupOrigin,
  OpponentLineup,
  PartialStanding,
  PlayerRole,
  SavedLineup,
  StandingRow,
} from "@/lib/types";

const ROLE_ORDER: Record<PlayerRole, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

/** Oltre queste squadre la pagina porta solo la propria formazione: le altre si chiedono una alla volta. */
export const INLINE_FORMATIONS = 100;

/**
 * Nelle leghe grandi toglie dalle formazioni altrui ciò che pesa: titolari, panchina e voti.
 * Quelle righe non vengono nemmeno lette, quindi «mancano i voti» si ricava dalla diretta.
 */
function deferFormations(opponents: OpponentLineup[], preview: Preview | null, locked: boolean) {
  if (opponents.length <= INLINE_FORMATIONS) return { opponents, awaiting: undefined };
  return {
    awaiting: Boolean(preview && locked && preview.scores.length > 0
      && preview.scores.every((score) => score.players.every((player) => player.voto === null))),
    opponents: opponents.map((opponent) => (opponent.isMine
      ? opponent
      : { ...opponent, slots: [], bench: [], sheet: undefined, deferred: true })),
  };
}

function teamOf(userId: string, participants: { userId: string; fantasyTeamId: string; teamName: string }[]) {
  const mine = participants.find((participant) => participant.userId === userId);
  return mine ? { id: mine.fantasyTeamId, name: mine.teamName } : null;
}

const CLOSED = new Set(["locked", "scored", "final"]);

export type GameweekRow = {
  id: string;
  number: number;
  deadline_at: string;
  status: string;
};

type SlotRow = {
  player_id: string;
  is_captain: boolean;
  is_vice_captain: boolean;
  is_starter?: boolean;
  slot_order?: number;
};

type LineupRow = {
  fantasy_team_id: string;
  lineup_slots: SlotRow[] | null;
};

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

function isLocked(gameweek: GameweekRow, now: number, inPlay: Set<number>) {
  return CLOSED.has(gameweek.status)
    || inPlay.has(gameweek.number)
    || new Date(gameweek.deadline_at).getTime() <= now;
}

function slotsOf(row: LineupRow): SlotRow[] {
  const slots = row.lineup_slots as SlotRow[] | SlotRow | null;
  if (!slots) return [];
  return Array.isArray(slots) ? slots : [slots];
}

function emptyPick(): LineupPick {
  return { playerIds: [], benchIds: [], captainId: null, viceId: null };
}

function orderedSlots(slots: SlotRow[], starter: boolean) {
  return slots
    .filter((slot) => (slot.is_starter !== false) === starter)
    .sort((left, right) => (left.slot_order ?? 0) - (right.slot_order ?? 0));
}

function pickFromSlots(slots: SlotRow[]): LineupPick {
  const starters = orderedSlots(slots, true);
  const captain = starters.find((slot) => slot.is_captain);
  const vice = starters.find((slot) => slot.is_vice_captain);
  return {
    playerIds: starters.map((slot) => slot.player_id),
    benchIds: orderedSlots(slots, false).map((slot) => slot.player_id),
    captainId: captain?.player_id ?? null,
    viceId: vice?.player_id ?? null,
  };
}

/** Le righe di una formazione del calcolo live, nella forma delle righe salvate. */
function slotRowsOf(slots: LineupSlotInput[]): Required<SlotRow>[] {
  return slots.map((slot, index) => ({
    player_id: slot.playerId,
    is_captain: Boolean(slot.isCaptain),
    is_vice_captain: Boolean(slot.isVice),
    is_starter: slot.benchOrder == null,
    slot_order: slot.benchOrder ?? index + 1,
  }));
}

function restrictPick(pick: LineupPick, rosterIds: Set<string>): LineupPick {
  const playerIds = pick.playerIds.filter((playerId) => rosterIds.has(playerId));
  const onPitch = new Set(playerIds);
  const benchIds = pick.benchIds.filter((playerId) => rosterIds.has(playerId) && !onPitch.has(playerId));
  return {
    playerIds,
    benchIds,
    captainId: pick.captainId && onPitch.has(pick.captainId) ? pick.captainId : null,
    viceId: pick.viceId && onPitch.has(pick.viceId) && pick.viceId !== pick.captainId ? pick.viceId : null,
  };
}

async function carriedLineup(
  admin: ReturnType<typeof createAdminSupabase>,
  teamId: string,
  seasonId: string,
  beforeNumber: number,
  roster: CatalogPlayer[],
  byId: Map<string, CatalogPlayer>,
) {
  // Le giornate precedenti e quelle già schierate si leggono insieme.
  const [{ data: weeks, error: weekError }, { data: saved, error: savedError }] = await Promise.all([
    admin
      .from("gameweeks")
      .select("id, number")
      .eq("season_id", seasonId)
      .lt("number", beforeNumber)
      .order("number", { ascending: false }),
    admin
      .from("lineups")
      .select("gameweek_id")
      .eq("fantasy_team_id", teamId),
  ]);
  if (weekError) throw new Error(weekError.message);
  const weekRows = (weeks ?? []) as { id: string; number: number }[];
  if (weekRows.length === 0) return null;
  if (savedError) throw new Error(savedError.message);
  const savedWeeks = new Set((saved ?? []).map((row) => row.gameweek_id as string));
  const source = weekRows.find((week) => savedWeeks.has(week.id));
  if (!source) return null;

  const rows = await lineupsFor(admin, source.id, [teamId]);
  const row = rows.find((item) => item.fantasy_team_id === teamId);
  if (!row) return null;
  // La proposta a video è la stessa formazione che verrebbe schierata d'ufficio.
  const roles = new Map([...byId].map(([id, player]) => [id, player.role]));
  const pick = carryLineup(roster, pickFromSlots(slotsOf(row)), roles);
  if (!pick) return null;
  return { pick, number: source.number };
}

export function loadLeagueHub(
  userId: string,
  leagueId: string,
  requestedGameweekId?: string | null,
): Promise<LeagueHubData> {
  return withReadMemo(() => buildLeagueHub(userId, leagueId, requestedGameweekId));
}

/** Listone, giornate della lega, stato delle partite e stagione. */
function hubFrame(
  admin: ReturnType<typeof createAdminSupabase>,
  league: { seasonId: string; startMatchday: number; endMatchday: number },
  now: number,
) {
  return Promise.all([
    loadCatalog(league.seasonId),
    admin
      .from("gameweeks")
      .select("id, number, deadline_at, status")
      .eq("season_id", league.seasonId)
      .gte("number", league.startMatchday)
      .lte("number", league.endMatchday)
      .order("number", { ascending: true }),
    loadWeekMatchState(admin, league.seasonId, now),
    getCurrentSeason(admin, league.seasonId),
  ]);
}

async function buildLeagueHub(
  userId: string,
  leagueId: string,
  requestedGameweekId?: string | null,
): Promise<LeagueHubData> {
  const leagueRead = early(getLeagueDetail(userId, leagueId));
  const admin = createAdminSupabase();
  const now = Date.now();
  // Calendario e partite dipendono solo da stagione e giornate: partono mentre si controllano i permessi.
  const frameRead = early(leagueFrame(leagueId).then((frame) => (frame ? hubFrame(admin, frame, now) : null)));
  const league = await leagueRead;
  const [catalog, gameweekQuery, matchState, season] = await frameRead ?? await hubFrame(admin, league, now);
  if (gameweekQuery.error) throw new Error(gameweekQuery.error.message);
  const byId = new Map(catalog.players.map((player) => [player.id, player]));

  const rows = (gameweekQuery.data ?? []) as GameweekRow[];
  const inPlay = matchState.inPlay;
  const liveWeek = rows.find((gameweek) => weekUnderway(gameweek, now, matchState)) ?? null;
  const next = liveWeek ? null : rows.find((gameweek) => !isLocked(gameweek, now, inPlay)) ?? null;
  const focus = liveWeek ?? next;
  const selected = rows.find((gameweek) => gameweek.id === requestedGameweekId)
    ?? focus
    ?? rows[rows.length - 1]
    ?? null;
  const locked = selected ? isLocked(selected, now, inPlay) : false;
  const editable = Boolean(selected && next && selected.id === next.id && !locked);

  const team = teamOf(userId, league.participants);
  const openWeek = rows.find((gameweek) => gameweek.status !== "scored" && gameweek.status !== "final") ?? null;
  const teamIds = league.participants.map((participant) => participant.fantasyTeamId);
  const selectedUnderway = selected ? weekUnderway(selected, now, matchState) : false;
  const lastClosed = [...rows].reverse().find((gameweek) => isLocked(gameweek, now, inPlay)) ?? null;
  const liveRound = [...rows].reverse().find((gameweek) =>
    isLocked(gameweek, now, inPlay) && gameweek.status !== "scored" && gameweek.status !== "final"
  ) ?? null;
  const fixtureWeek = liveRound ?? next ?? lastClosed;

  const rosterRead = early(team && selected
    ? rosterForGameweek(admin, team.id, selected.number, byId).then((players) => (
      openWeek && selected.number === openWeek.number && players.length > 0
        ? attachAvailability(players, openWeek.number)
        : players
    ))
    : Promise.resolve([] as CatalogPlayer[]));
  const lineupsRead = early(selected && teamIds.length
    ? lineupsFor(admin, selected.id, teamIds, teamIds.length > INLINE_FORMATIONS ? { teamId: team?.id ?? null } : undefined)
    : Promise.resolve([] as Awaited<ReturnType<typeof lineupsFor>>));
  const carriedRead = team && selected && editable
    ? early(Promise.all([rosterRead, lineupsRead]).then(([players, saved]) => (
      saved.some((row) => row.fantasy_team_id === team.id)
        ? null
        : carriedLineup(admin, team.id, league.seasonId, selected.number, players, byId)
    )))
    : null;

  const [roster, lineupRows, standingPack, selectedPreview, livePreviewOther, stamp, fixtures, selectedFixturesExtra] = await Promise.all([
    rosterRead,
    lineupsRead,
    standingsFor(admin, league, league.participants, rows, now, inPlay),
    selectedUnderway && selected
      ? loadPreview(selected.id, league.id, teamIds)
      : Promise.resolve(null),
    liveWeek && liveWeek.id !== selected?.id
      ? loadPreview(liveWeek.id, league.id, teamIds)
      : Promise.resolve(null),
    team && focus
      ? admin.from("lineups").select("saved_at").eq("fantasy_team_id", team.id).eq("gameweek_id", focus.id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    fixtureWeek ? fixturesFor(admin, fixtureWeek.id, catalog.clubs) : Promise.resolve([] as HubFixture[]),
    selected && (!fixtureWeek || selected.id !== fixtureWeek.id)
      ? fixturesFor(admin, selected.id, catalog.clubs)
      : Promise.resolve(null as HubFixture[] | null),
  ]);

  const mine = team ? lineupRows.find((row) => row.fantasy_team_id === team.id) : undefined;
  const rosterIds = new Set(roster.map((player) => player.id));
  let lineup = mine ? restrictPick(pickFromSlots(slotsOf(mine)), rosterIds) : emptyPick();
  let lineupOrigin: LineupOrigin = mine ? "saved" : "empty";
  let carriedFromMatchday: number | null = null;
  // Giornata chiusa senza formazione salvata: vale quella d'ufficio che registrerà il calcolo.
  const officeRows = (teamId: string) => {
    if (!locked || !selectedPreview?.office.has(teamId)) return null;
    const found = selectedPreview.lineups.find((item) => item.fantasyTeamId === teamId);
    return found ? slotRowsOf(found.slots) : null;
  };
  const myOffice = !mine && team ? officeRows(team.id) : null;
  if (myOffice) {
    lineup = restrictPick(pickFromSlots(myOffice), rosterIds);
    lineupOrigin = "office";
  }
  const savedByTeam = new Map(lineupRows.map((item) => [item.fantasy_team_id, item]));
  const opponents: OpponentLineup[] = league.participants.map((participant) => {
    const saved = savedByTeam.get(participant.fantasyTeamId);
    const office = saved ? null : officeRows(participant.fantasyTeamId);
    const row = saved ?? (office ? { fantasy_team_id: participant.fantasyTeamId, lineup_slots: office } : undefined);
    const isMine = participant.fantasyTeamId === team?.id;
    const revealed = isMine || locked;
    const named = (slot: SlotRow) => {
      const player = byId.get(slot.player_id);
      return {
        playerId: slot.player_id,
        fullName: player?.fullName ?? "Calciatore",
        role: player?.role ?? "MID" as const,
        clubShort: player?.clubShort ?? "",
        isCaptain: slot.is_captain,
        isVice: slot.is_vice_captain,
      };
    };
    const source = revealed && row ? slotsOf(row) : [];
    const slots = source
      .filter((slot) => slot.is_starter !== false)
      .map(named)
      .sort((left, right) => ROLE_ORDER[left.role] - ROLE_ORDER[right.role] || left.fullName.localeCompare(right.fullName, "it"));
    const bench = source
      .filter((slot) => slot.is_starter === false)
      .sort((left, right) => (left.slot_order ?? 0) - (right.slot_order ?? 0))
      .map(named);
    return {
      fantasyTeamId: participant.fantasyTeamId,
      teamName: participant.teamName,
      displayName: participant.displayName,
      isMine,
      filed: Boolean(row),
      office: Boolean(office),
      revealed,
      // Prima della chiusura la formazione degli altri resta coperta, voti compresi.
      sheet: selectedPreview && locked && source.length > 0
        ? lineupSheet(pickFromSlots(source), byId, selectedPreview, participant.fantasyTeamId)
        : undefined,
      slots,
      bench,
    };
  });
  const livePreview = liveWeek
    ? (liveWeek.id === selected?.id ? selectedPreview : livePreviewOther)
    : null;
  const [partial, live, checkpointHistory, lastRound, carried] = await Promise.all([
    selectedPreview
      ? Promise.resolve(partialFromPreview(league.participants, selectedPreview, opponents))
      : partialStandings(admin, league.participants, selected?.id ?? null, opponents, standingPack.weekPoints),
    liveStandingsFor(league.id, standingPack.rows, livePreview),
    loadCheckpointHistory({
      leagueId: league.id,
      seasonId: league.seasonId,
      teamId: team?.id ?? null,
      startMatchday: league.startMatchday,
      checkpoints: league.rules.checkpoints,
      participants: league.participants.map((person) => ({
        fantasyTeamId: person.fantasyTeamId,
        teamName: person.teamName,
      })),
      gameweeks: rows.map((gameweek) => ({ id: gameweek.id, number: gameweek.number, status: gameweek.status })),
      rules: league.rules,
      knownPoints: standingPack.weekPoints,
    }),
    !lastClosed
      ? Promise.resolve([] as PartialStanding[])
      : livePreview && lastClosed.id === liveWeek?.id
        ? Promise.resolve(partialFromPreview(league.participants, livePreview, []))
        : partialStandings(admin, league.participants, lastClosed.id, [], standingPack.weekPoints),
    carriedRead ?? Promise.resolve(null),
  ]);
  if (carried) {
    lineup = carried.pick;
    lineupOrigin = "previous";
    carriedFromMatchday = carried.number;
  }
  const liveSheet = selectedPreview && team
    ? lineupSheet(lineup, byId, selectedPreview, team.id)
    : null;

  let lineupSaved = false;
  let lineupSavedAt: string | null = null;
  if (team && focus) {
    if (stamp.error && /saved_at|schema cache/i.test(stamp.error.message)) {
      const saved = await admin
        .from("lineups")
        .select("id")
        .eq("fantasy_team_id", team.id)
        .eq("gameweek_id", focus.id)
        .maybeSingle();
      if (saved.error) throw new Error(saved.error.message);
      lineupSaved = Boolean(saved.data);
    } else if (stamp.error) {
      throw new Error(stamp.error.message);
    } else {
      lineupSaved = Boolean(stamp.data);
      lineupSavedAt = (stamp.data?.saved_at as string | null) ?? null;
    }
  }
  const selectedFixtures = selected && fixtureWeek && selected.id === fixtureWeek.id
    ? fixtures
    : selectedFixturesExtra ?? [];

  const formations = deferFormations(opponents, selectedPreview, locked);

  return {
    league,
    gameweeks: rows.map((gameweek) => ({
      id: gameweek.id,
      number: gameweek.number,
      deadlineAt: gameweek.deadline_at,
      status: gameweek.status,
      locked: isLocked(gameweek, now, inPlay),
      isNext: next?.id === gameweek.id,
    })),
    selectedGameweekId: selected?.id ?? null,
    editable,
    revealOpponents: locked,
    roster,
    lineup,
    lineupOrigin,
    carriedFromMatchday,
    opponents: formations.opponents,
    awaiting: formations.awaiting,
    squads: [],
    partial,
    liveSheet,
    standings: standingPack.rows,
    liveStandings: live.rows,
    liveReady: live.ready,
    checkpointHistory,
    home: {
      competitionName: season.competitionName,
      phase: liveWeek ? "live" : next ? "countdown" : "none",
      deadlineAt: next?.deadline_at ?? null,
      gameweekNumber: focus?.number ?? null,
      focusGameweekId: focus?.id ?? null,
      lineupSaved,
      lineupSavedAt,
      lastRoundNumber: lastClosed?.number ?? null,
      lastRound,
      fixtureGameweekNumber: fixtureWeek?.number ?? null,
      fixtures,
      selectedFixtureNumber: selected?.number ?? null,
      selectedFixtures,
    },
  };
}

async function fixturesFor(
  admin: ReturnType<typeof createAdminSupabase>,
  gameweekId: string,
  clubs: { id: string; shortName: string; name: string }[] | Promise<{ id: string; shortName: string; name: string }[]>,
): Promise<HubFixture[]> {
  const extended = await admin
    .from("real_matches")
    .select("id, kickoff_at, status, home_club_id, away_club_id, home_goals, away_goals")
    .eq("gameweek_id", gameweekId)
    .order("kickoff_at", { ascending: true });
  const plain = extended.error && /home_goals|away_goals/i.test(extended.error.message)
    ? await admin
      .from("real_matches")
      .select("id, kickoff_at, status, home_club_id, away_club_id")
      .eq("gameweek_id", gameweekId)
      .order("kickoff_at", { ascending: true })
    : extended;
  if (plain.error) throw new Error(plain.error.message);
  const names = new Map((await clubs).map((club) => [club.id, club.shortName || club.name]));
  return (plain.data ?? []).map((row) => {
    const record = row as {
      id: string;
      kickoff_at: string;
      status: string;
      home_club_id: string;
      away_club_id: string;
      home_goals?: number | null;
      away_goals?: number | null;
    };
    return {
      id: record.id,
      home: names.get(record.home_club_id) ?? "Casa",
      away: names.get(record.away_club_id) ?? "Trasferta",
      kickoffAt: record.kickoff_at,
      status: record.status,
      homeGoals: record.home_goals == null ? null : Number(record.home_goals),
      awayGoals: record.away_goals == null ? null : Number(record.away_goals),
    };
  });
}

export type CalendarWeek = {
  selectedGameweekId: string;
  number: number;
  revealOpponents: boolean;
  opponents: OpponentLineup[];
  awaiting?: boolean;
  partial: PartialStanding[];
  selectedFixtures: HubFixture[];
};

function oneRow<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function clubShortOf(translations: { locale?: string; name?: string; short_name?: string } | { locale?: string; name?: string; short_name?: string }[] | null, code: string) {
  const list = Array.isArray(translations) ? translations : translations ? [translations] : [];
  const label = list.find((item) => item.locale === "it") ?? list[0];
  return { name: label?.name || code, shortName: label?.short_name || label?.name || code };
}

/** Le formazioni di una giornata per le squadre indicate, con voti in diretta se la giornata è aperta. */
async function weekFormations<T = undefined>(
  userId: string,
  leagueId: string,
  gameweekId: string,
  onlyTeamId?: string,
  /** Altre letture che hanno bisogno solo di lega e giornata: partono insieme alle formazioni. */
  alongside?: (league: Awaited<ReturnType<typeof getLeagueDetail>>, row: GameweekRow) => T,
) {
  const leagueRead = early(getLeagueDetail(userId, leagueId));
  const admin = createAdminSupabase();
  const readWeek = (seasonId: string) => admin
    .from("gameweeks")
    .select("id, number, deadline_at, status")
    .eq("id", gameweekId)
    .eq("season_id", seasonId)
    .maybeSingle();
  // La giornata si chiede appena si sa la stagione, mentre si controllano i permessi.
  const weekAhead = early(leagueFrame(leagueId).then(async (frame) => (frame ? await readWeek(frame.seasonId) : null)));
  const league = await leagueRead;
  const week = await weekAhead ?? await readWeek(league.seasonId);
  if (week.error) throw new Error(week.error.message);
  if (!week.data) throw httpError("Giornata non trovata in questa stagione.", 404);
  const row = week.data as GameweekRow;
  const locked = CLOSED.has(row.status) || new Date(row.deadline_at).getTime() <= Date.now();
  const team = teamOf(userId, league.participants);
  const participants = onlyTeamId
    ? league.participants.filter((participant) => participant.fantasyTeamId === onlyTeamId)
    : league.participants;
  if (onlyTeamId && participants.length === 0) throw httpError("Questa squadra non è in questa lega.", 404);
  const teamIds = participants.map((participant) => participant.fantasyTeamId);
  const started = alongside?.(league, row);
  // Lega grande: si mostra solo la propria formazione, le altre si chiedono una alla volta.
  const sparse = !onlyTeamId && league.participants.length > INLINE_FORMATIONS;
  // Giornata chiusa e non ancora calcolata: chi non ha salvato gioca con la formazione d'ufficio.
  const [savedRows, preview] = await Promise.all([
    teamIds.length ? lineupsFor(admin, row.id, teamIds, sparse ? { teamId: team?.id ?? null } : undefined) : Promise.resolve([]),
    locked && row.status !== "scored" && row.status !== "final" ? loadPreview(row.id, league.id, teamIds) : Promise.resolve(null),
  ]);
  const officeTeams = new Set<string>();
  const lineupRows = [...savedRows];
  const wanted = new Set(teamIds);
  const saved = new Set(lineupRows.map((item) => item.fantasy_team_id));
  for (const lineup of preview?.lineups ?? []) {
    if (!lineup.office || !wanted.has(lineup.fantasyTeamId)) continue;
    officeTeams.add(lineup.fantasyTeamId);
    if (saved.has(lineup.fantasyTeamId)) continue;
    const shown = !sparse || lineup.fantasyTeamId === team?.id;
    lineupRows.push({ fantasy_team_id: lineup.fantasyTeamId, lineup_slots: shown ? slotRowsOf(lineup.slots) : [] });
  }
  const playerIds = [...new Set(lineupRows.flatMap((item) => slotsOf(item).map((slot) => slot.player_id)))];
  const byId = new Map<string, CatalogPlayer>();
  if (playerIds.length > 0) {
    // In una lega grande i calciatori schierati sono troppi per un solo indirizzo.
    const [players, regs] = await Promise.all([
      readAllChunks(playerIds, (ids, from, to) => admin
        .from("players")
        .select("id, full_name")
        .in("id", ids)
        .order("id")
        .range(from, to)),
      readAllChunks(playerIds, (ids, from, to) => admin
        .from("player_registrations")
        .select("player_id, role, club_id, effective_from_gameweek, effective_to_gameweek, clubs(id, code, club_translations(locale, name, short_name))")
        .eq("season_id", league.seasonId)
        .in("player_id", ids)
        .order("id")
        .range(from, to)),
    ]);
    if (players.error) throw new Error(players.error.message);
    if (regs.error) throw new Error(regs.error.message);
    const names = new Map(players.data.map((item) => [item.id as string, item.full_name as string]));
    const chosen = new Map<string, { role: PlayerRole; clubId: string; from: number }>();
    for (const item of regs.data) {
      const from = Number(item.effective_from_gameweek);
      const until = item.effective_to_gameweek == null ? null : Number(item.effective_to_gameweek);
      if (from > row.number || (until !== null && until < row.number)) continue;
      const previous = chosen.get(item.player_id as string);
      if (!previous || from >= previous.from) {
        chosen.set(item.player_id as string, { role: item.role as PlayerRole, clubId: item.club_id as string, from });
      }
    }
    // I club arrivano insieme ai ruoli: una lettura in meno.
    type ClubRow = { code: string; club_translations: { locale?: string; short_name?: string; name?: string }[] | null };
    const clubById = new Map(regs.data.flatMap((item) => {
      const club = oneRow((item as unknown as { clubs: ClubRow | ClubRow[] | null }).clubs);
      if (!club) return [];
      return [[item.club_id as string, { code: club.code, ...clubShortOf(club.club_translations, club.code) }] as const];
    }));
    for (const [playerId, registration] of chosen) {
      const club = clubById.get(registration.clubId);
      byId.set(playerId, {
        id: playerId,
        fullName: names.get(playerId) ?? "Calciatore",
        role: registration.role,
        clubId: registration.clubId,
        clubCode: club?.code ?? "",
        clubName: club?.name ?? "",
        clubShort: club?.shortName ?? "",
      });
    }
  }
  const lineupByTeam = new Map(lineupRows.map((item) => [item.fantasy_team_id, item]));
  const opponents: OpponentLineup[] = participants.map((participant) => {
    const lineup = lineupByTeam.get(participant.fantasyTeamId);
    const isMine = participant.fantasyTeamId === team?.id;
    const revealed = isMine || locked;
    const named = (slot: SlotRow) => {
      const player = byId.get(slot.player_id);
      return {
        playerId: slot.player_id,
        fullName: player?.fullName ?? "Calciatore",
        role: player?.role ?? "MID" as const,
        clubShort: player?.clubShort ?? "",
        isCaptain: slot.is_captain,
        isVice: slot.is_vice_captain,
      };
    };
    const source = revealed && lineup ? slotsOf(lineup) : [];
    return {
      fantasyTeamId: participant.fantasyTeamId,
      teamName: participant.teamName,
      displayName: participant.displayName,
      isMine,
      filed: Boolean(lineup),
      office: officeTeams.has(participant.fantasyTeamId),
      revealed,
      sheet: preview && locked && source.length > 0
        ? lineupSheet(pickFromSlots(source), byId, preview, participant.fantasyTeamId)
        : undefined,
      slots: source.filter((slot) => slot.is_starter !== false).map(named).sort((left, right) => ROLE_ORDER[left.role] - ROLE_ORDER[right.role] || left.fullName.localeCompare(right.fullName, "it")),
      bench: source.filter((slot) => slot.is_starter === false).sort((left, right) => (left.slot_order ?? 0) - (right.slot_order ?? 0)).map(named),
    };
  });
  return { league, admin, row, locked, preview, opponents, teamIds, started };
}

/** Una sola formazione, per le leghe grandi: stesse regole di visibilità del calendario. */
export function loadOpponentLineup(userId: string, leagueId: string, gameweekId: string, fantasyTeamId: string) {
  return withReadMemo(async () => {
    const { opponents } = await weekFormations(userId, leagueId, gameweekId, fantasyTeamId);
    return opponents[0];
  });
}

export function loadCalendarWeek(userId: string, leagueId: string, gameweekId: string): Promise<CalendarWeek> {
  return withReadMemo(() => buildCalendarWeek(userId, leagueId, gameweekId));
}

async function buildCalendarWeek(userId: string, leagueId: string, gameweekId: string): Promise<CalendarWeek> {
  const admin = createAdminSupabase();
  const readClubs = async (seasonId: string) => {
    const seasonClubs = await admin
      .from("season_clubs")
      .select("club_id, clubs(code, club_translations(locale, name, short_name))")
      .eq("season_id", seasonId);
    if (seasonClubs.error) throw new Error(seasonClubs.error.message);
    return (seasonClubs.data ?? []).map((item) => {
      const club = oneRow(item.clubs as { code?: string; club_translations?: { locale?: string; name?: string; short_name?: string }[] } | { code?: string; club_translations?: { locale?: string; name?: string; short_name?: string }[] }[] | null);
      const label = clubShortOf(club?.club_translations ?? null, club?.code ?? "Club");
      return { id: item.club_id as string, name: label.name, shortName: label.shortName };
    });
  };
  const { league, row, locked, preview, opponents, started } = await weekFormations(userId, leagueId, gameweekId, undefined, (found, week) => {
    const teamIds = found.participants.map((participant) => participant.fantasyTeamId);
    const countedRead = async () => {
      if (week.status !== "scored" && week.status !== "final") return null;
      try {
        return await fantasyPointsForLeague(found.id, found.seasonId, teamIds, [{ id: week.id, number: week.number }]);
      } catch (error) {
        void reportError("Lega: punti della giornata in calendario", error);
        return null;
      }
    };
    const counted = early(countedRead());
    return {
      counted,
      // I punti salvati servono solo quando non c'è la diretta.
      saved: week.status === "scored" || week.status === "final" || new Date(week.deadline_at).getTime() > Date.now()
        ? early(partialStandings(admin, found.participants, week.id, [], counted))
        : null,
      fixtures: early(fixturesFor(admin, week.id, early(readClubs(found.seasonId)))),
    };
  });
  const [partial, selectedFixtures] = await Promise.all([
    preview
      ? Promise.resolve(partialFromPreview(league.participants, preview, opponents))
      // Chi ha schierato si sa solo ora: si aggiunge ai punti già letti.
      : (started?.saved ?? partialStandings(admin, league.participants, row.id, [], started?.counted ?? null)).then((rows) => {
        const filed = new Set(opponents.filter((lineup) => lineup.filed).map((lineup) => lineup.fantasyTeamId));
        return rows.map((item) => ({ ...item, filed: filed.has(item.fantasyTeamId) }));
      }),
    started?.fixtures ?? Promise.resolve([] as HubFixture[]),
  ]);
  return {
    selectedGameweekId: row.id,
    number: row.number,
    revealOpponents: locked,
    ...deferFormations(opponents, preview, locked),
    partial,
    selectedFixtures,
  };
}

export async function loadLeagueRosters(
  userId: string,
  leagueId: string,
  gameweekNumber: number,
  players: CatalogPlayer[],
) {
  const admin = createAdminSupabase();
  const league = await getLeagueDetail(userId, leagueId);
  const team = teamOf(userId, league.participants);
  const byId = new Map(players.map((player) => [player.id, player]));
  const squads = await squadsFor(admin, league.participants, team?.id ?? null, gameweekNumber, byId);
  return { leagueName: league.name, squads: squads.filter((squad) => !squad.isMine) };
}

export async function loadLeagueSquads(userId: string, leagueId: string, gameweekNumber?: number, onlyTeamId?: string) {
  const admin = createAdminSupabase();
  const league = await getLeagueDetail(userId, leagueId);
  const catalog = await loadCatalog(league.seasonId);
  const byId = new Map(catalog.players.map((player) => [player.id, player]));
  const team = teamOf(userId, league.participants);
  return squadsFor(
    admin,
    // Una sola squadra, se la pagina ne apre una: nelle leghe grandi non si leggono tutte.
    onlyTeamId ? league.participants.filter((participant) => participant.fantasyTeamId === onlyTeamId) : league.participants,
    team?.id ?? null,
    gameweekNumber ?? league.startMatchday,
    byId,
  );
}

async function squadsFor(
  admin: ReturnType<typeof createAdminSupabase>,
  participants: LeagueHubData["league"]["participants"],
  myTeamId: string | null,
  gameweekNumber: number,
  byId: Map<string, CatalogPlayer>,
): Promise<LeagueSquad[]> {
  const teamIds = participants.map((participant) => participant.fantasyTeamId);
  if (teamIds.length === 0) return [];
  const { data, error } = await readAllChunks(teamIds, (ids, from, to) => admin
    .from("roster_stints")
    .select("fantasy_team_id, player_id, active_from_gameweek, active_until_gameweek")
    .in("fantasy_team_id", ids)
    .order("id")
    .range(from, to));
  if (error) throw new Error(error.message);

  const stintsByTeam = new Map<string, typeof data>();
  for (const stint of data) {
    const list = stintsByTeam.get(stint.fantasy_team_id as string);
    if (list) list.push(stint);
    else stintsByTeam.set(stint.fantasy_team_id as string, [stint]);
  }

  return participants.map((participant) => {
    const players = (stintsByTeam.get(participant.fantasyTeamId) ?? [])
      .filter((stint) => {
        const from = stint.active_from_gameweek as number;
        const until = stint.active_until_gameweek as number | null;
        return from <= gameweekNumber && (until === null || until >= gameweekNumber);
      })
      .map((stint) => byId.get(stint.player_id as string))
      .filter((player): player is CatalogPlayer => Boolean(player))
      .sort((left, right) =>
        ROLE_ORDER[left.role] - ROLE_ORDER[right.role]
        || left.fullName.localeCompare(right.fullName, "it"),
      )
      .map((player) => ({
        id: player.id,
        fullName: player.fullName,
        role: player.role,
        clubShort: player.clubShort,
      }));
    return {
      fantasyTeamId: participant.fantasyTeamId,
      teamName: participant.teamName,
      displayName: participant.displayName,
      isMine: participant.fantasyTeamId === myTeamId,
      players,
    };
  });
}

async function loadPreview(gameweekId: string, leagueId: string, teamIds: string[]) {
  try {
    const preview = await previewProvisional(gameweekId, new Date(), teamIds);
    const { definition, rules } = await definitionForLeague(createAdminSupabase(), leagueId, preview.definition, preview.gameweekNumber);
    const stats = preview.stats;
    return {
      gameweekNumber: preview.gameweekNumber,
      definition,
      rules,
      stats,
      votesRead: preview.votesRead,
      lineups: preview.lineups,
      /** Squadre che giocano con la formazione d'ufficio, non ancora registrata. */
      office: new Set(preview.lineups.filter((lineup) => lineup.office).map((lineup) => lineup.fantasyTeamId)),
      scores: preview.lineups.map((lineup) => projectLiveScore(
        lineup.fantasyTeamId,
        gameweekId,
        lineup.slots,
        stats,
        definition,
      )),
    };
  } catch (error) {
    void reportError("Lega: punteggi in diretta", error);
    return null;
  }
}

type Preview = NonNullable<Awaited<ReturnType<typeof loadPreview>>>;

/** Punti live di una squadra in questa lega: formazione d'ufficio e penalità come nel calcolo finale. */
function previewPoints(preview: Preview, teamId: string) {
  const score = preview.scores.find((item) => item.fantasyTeamId === teamId);
  return teamWeekPoints(preview.rules, {
    points: score ? score.provisionalTotal : null,
    office: preview.office.has(teamId),
  });
}

function partialFromPreview(
  participants: LeagueHubData["league"]["participants"],
  preview: Preview,
  lineups: OpponentLineup[],
): PartialStanding[] {
  const filed = new Set(lineups.filter((lineup) => lineup.filed).map((lineup) => lineup.fantasyTeamId));
  const scored = new Set(preview.scores.map((score) => score.fantasyTeamId));
  const ranked = participants.map((participant) => ({
    rank: 0,
    fantasyTeamId: participant.fantasyTeamId,
    teamName: participant.teamName,
    displayName: participant.displayName,
    points: round2(previewPoints(preview, participant.fantasyTeamId) ?? 0),
    filed: filed.has(participant.fantasyTeamId) || scored.has(participant.fantasyTeamId),
    office: preview.office.has(participant.fantasyTeamId),
    live: true,
  })).sort((left, right) => {
    if (right.points !== left.points) return right.points - left.points;
    return left.teamName.localeCompare(right.teamName, "it");
  });
  let lastPoints: number | null = null;
  ranked.forEach((row, index) => {
    if (row.points !== lastPoints) {
      row.rank = index + 1;
      lastPoints = row.points;
    } else {
      row.rank = ranked[index - 1]?.rank ?? index + 1;
    }
  });
  return ranked;
}

function lineupSheet(
  lineup: LineupPick,
  byId: ReadonlyMap<string, CatalogPlayer>,
  preview: NonNullable<Awaited<ReturnType<typeof loadPreview>>>,
  fantasyTeamId: string,
): LiveLineupSheet {
  const score = preview.scores.find((item) => item.fantasyTeamId === fantasyTeamId);
  const played = new Map((score?.players ?? []).map((player) => [player.playerId, player]));
  const eventsOf = (playerId: string, role: PlayerRole) => {
    const stat = preview.stats.get(playerId);
    return eventsFromLines([
      ...eventLines(stat, role, preview.definition, isPolitical(stat, preview.definition)),
      ...captainDoubleLines(played.get(playerId)),
    ]);
  };
  const heldOf = (playerId: string) => Boolean(preview.stats.get(playerId)?.postponed) && preview.stats.get(playerId)?.voto == null;
  const rowFor = (playerId: string, isCaptain: boolean, isVice: boolean): LivePlayerRow | null => {
    const player = byId.get(playerId);
    const rated = played.get(playerId);
    if (!player || !rated) return null;
    return {
      playerId,
      fullName: player.fullName,
      role: player.role,
      clubShort: player.clubShort,
      isCaptain,
      isVice,
      voto: rated.voto,
      bonus: rated.voto === null ? null : rated.bonusPoints,
      // Per chi fa il capitano il malus conta due volte, nel numero e nel fantavoto.
      malus: rated.voto === null ? null : rated.malusPoints * rated.malusFactor,
      fantavoto: rated.playerPoints ?? rated.fantavoto,
      formula: liveFormula(rated.voto, rated.bonusPoints, rated.malusPoints * rated.malusFactor),
      waiting: rated.voto === null && !heldOf(playerId) && !preview.votesRead.has(playerId),
      held: heldOf(playerId),
      events: eventsOf(playerId, player.role),
    };
  };
  const onField = score?.players ?? [];
  const onFieldIds = new Set(onField.map((player) => player.playerId));
  return {
    starters: onField.flatMap((player) => {
      const row = rowFor(player.playerId, player.playerId === lineup.captainId, player.playerId === lineup.viceId);
      return row ? [row] : [];
    }),
    bench: lineup.benchIds.flatMap((playerId) => {
      if (onFieldIds.has(playerId)) return [];
      const player = byId.get(playerId);
      if (!player) return [];
      const stat = preview.stats.get(playerId);
      const rated = filedPlayerScore(stat, player.role, preview.definition, 1);
      return [{
        playerId,
        fullName: player.fullName,
        role: player.role,
        clubShort: player.clubShort,
        isCaptain: false,
        isVice: false,
        voto: rated.voto,
        bonus: rated.bonus,
        malus: rated.malus,
        fantavoto: rated.fantavoto,
        formula: liveFormula(rated.voto, rated.bonus ?? 0, rated.malus ?? 0),
        waiting: rated.voto === null && !heldOf(playerId) && !preview.votesRead.has(playerId),
        held: heldOf(playerId),
        events: eventsOf(playerId, player.role),
      }];
    }),
    partialTotal: partialTotalOf(preview, fantasyTeamId),
    office: preview.office.has(fantasyTeamId),
    penalty: preview.rules.missedLineup === "penalty" && (!score || preview.office.has(fantasyTeamId))
      ? preview.rules.missedLineupPenalty
      : null,
  };
}

function partialTotalOf(preview: Preview, fantasyTeamId: string) {
  const points = previewPoints(preview, fantasyTeamId);
  return points === null ? null : round2(points);
}

async function partialStandings(
  admin: ReturnType<typeof createAdminSupabase>,
  participants: LeagueHubData["league"]["participants"],
  gameweekId: string | null,
  lineups: OpponentLineup[],
  /** I punti con le regole di lega, anche ancora in arrivo: si leggono insieme ai salvati. */
  pointsRead: ReadonlyMap<string, number> | null | Promise<ReadonlyMap<string, number> | null>,
): Promise<PartialStanding[]> {
  const filed = new Set(lineups.filter((lineup) => lineup.filed).map((lineup) => lineup.fantasyTeamId));
  const scores = new Map<string, { points: number; live: boolean }>();
  const teamIds = participants.map((participant) => participant.fantasyTeamId);
  const pointsPending = Promise.resolve(pointsRead);
  early(pointsPending);
  if (gameweekId && teamIds.length > 0) {
    const scoresWith = (columns: string) => readAllChunks(teamIds, (ids, from, to) => admin
      .from("team_gameweek_scores")
      .select(columns)
      .eq("gameweek_id", gameweekId)
      .in("fantasy_team_id", ids)
      .order("fantasy_team_id")
      .range(from, to)
      .returns<Record<string, unknown>[]>());
    const extended = await scoresWith("fantasy_team_id, total, provisional_total, is_live");
    const rows = extended.error && /provisional_total|is_live/i.test(extended.error.message)
      ? await scoresWith("fantasy_team_id, total")
      : extended;
    if (rows.error) throw new Error(rows.error.message);
    const leaguePoints = await pointsPending;
    for (const row of rows.data) {
      const record = row as unknown as {
        fantasy_team_id: string;
        total: number | string | null;
        provisional_total?: number | string | null;
        is_live?: boolean;
      };
      const live = Boolean(record.is_live);
      const counted = leaguePoints?.get(`${record.fantasy_team_id}:${gameweekId}`);
      scores.set(record.fantasy_team_id, {
        points: live ? Number(record.provisional_total ?? 0) : counted ?? Number(record.total ?? 0),
        live,
      });
    }
  }

  const ranked = participants.map((participant) => {
    const cell = scores.get(participant.fantasyTeamId);
    return {
      rank: 0,
      fantasyTeamId: participant.fantasyTeamId,
      teamName: participant.teamName,
      displayName: participant.displayName,
      points: cell ? round2(cell.points) : null,
      filed: filed.has(participant.fantasyTeamId),
      live: cell?.live ?? false,
    };
  }).sort((left, right) => {
    if (left.points === null && right.points === null) return left.teamName.localeCompare(right.teamName, "it");
    if (left.points === null) return 1;
    if (right.points === null) return -1;
    if (right.points !== left.points) return right.points - left.points;
    return left.teamName.localeCompare(right.teamName, "it");
  });
  let lastPoints: number | null = null;
  ranked.forEach((row, index) => {
    if (row.points === null) {
      row.rank = 0;
      return;
    }
    if (row.points !== lastPoints) {
      row.rank = index + 1;
      lastPoints = row.points;
    } else {
      row.rank = ranked[index - 1]?.rank ?? index + 1;
    }
  });
  return ranked;
}

async function rosterForGameweek(
  admin: ReturnType<typeof createAdminSupabase>,
  teamId: string,
  gameweekNumber: number,
  byId: Map<string, CatalogPlayer>,
) {
  const { data, error } = await admin
    .from("roster_stints")
    .select("player_id, active_from_gameweek, active_until_gameweek")
    .eq("fantasy_team_id", teamId);
  if (error) throw new Error(error.message);

  return (data ?? [])
    .filter((stint) => {
      const from = stint.active_from_gameweek as number;
      const until = stint.active_until_gameweek as number | null;
      return from <= gameweekNumber && (until === null || until >= gameweekNumber);
    })
    .map((stint) => byId.get(stint.player_id as string))
    .filter((player): player is CatalogPlayer => Boolean(player))
    .sort((a, b) => a.role.localeCompare(b.role) || a.fullName.localeCompare(b.fullName, "it"));
}

/**
 * Le formazioni di una giornata per le squadre indicate. Con `slotsOnlyOf` (leghe grandi) le righe
 * dei calciatori si leggono solo per quella squadra: delle altre serve sapere che hanno schierato.
 */
async function lineupsFor(
  admin: ReturnType<typeof createAdminSupabase>,
  gameweekId: string,
  teamIds: string[],
  slotsOnlyOf?: { teamId: string | null },
) {
  const full = slotsOnlyOf ? teamIds.filter((teamId) => teamId === slotsOnlyOf.teamId) : teamIds;
  type LineupRecord = { id: string; fantasy_team_id: string; lineup_slots?: EmbeddedSlots };
  const read = (ids: string[], columns: string) => readAllChunks<LineupRecord>(ids, (part, from, to) => admin
    .from("lineups")
    .select(columns)
    .eq("gameweek_id", gameweekId)
    .in("fantasy_team_id", part)
    .order("id")
    .range(from, to)
    .returns<LineupRecord[]>());
  const extended = await read(full, `id, fantasy_team_id, lineup_slots(${SLOT_COLUMNS})`);
  const detailed = extended.error && MISSING_BENCH.test(extended.error.message)
    ? await read(full, `id, fantasy_team_id, lineup_slots(${BASIC_SLOT_COLUMNS})`)
    : extended;
  if (detailed.error) throw new Error(detailed.error.message);
  const withSlots = new Set(full);
  const bare = await read(teamIds.filter((teamId) => !withSlots.has(teamId)), "id, fantasy_team_id");
  if (bare.error) throw new Error(bare.error.message);

  return [...detailed.data, ...bare.data].map((row) => ({
    fantasy_team_id: row.fantasy_team_id,
    lineup_slots: slotsInOrder(row.lineup_slots).map((slot) => ({
      player_id: slot.player_id,
      is_captain: Boolean(slot.is_captain),
      is_vice_captain: Boolean(slot.is_vice_captain),
      is_starter: slot.is_starter !== false,
      slot_order: Number(slot.slot_order ?? 0),
    })),
  }));
}

type StandingOptions = {
  lateEntry: ReturnType<typeof entryPolicy>;
  phases: LeaguePhase[];
  goalBands: LeagueRules["goalBands"] | null;
  calendar: LeagueRules["h2h"];
  weekPoints: Map<string, number> | null;
};

/** La classifica di una lega. La usano la schermata della lega e l'Albo d'oro: il calcolo è uno solo. */
export async function standingsFor(
  admin: ReturnType<typeof createAdminSupabase>,
  league: { id: string; seasonId: string; startMatchday: number },
  participants: LeagueHubData["league"]["participants"],
  gameweeks: GameweekRow[],
  now: number,
  inPlay: Set<number>,
  parts?: Map<string, ScoreParts>,
  filed?: Map<string, { office: boolean }>,
): Promise<{ rows: StandingRow[]; weekPoints: Map<string, number> | null }> {
  const settings = await readLeagueSettings(admin, league.id);
  if (!settings.ready) {
    const fromDatabase = await standingsFromDatabase(admin, league.id, participants);
    if (fromDatabase) return { rows: fromDatabase, weekPoints: null };
  }
  // Prima del via del campionato la classifica è vuota.
  if (settings.ready && awaitsStart(settings.rules)) {
    return { rows: rankStandings(participants.map((participant) => emptyStanding(participant))), weekPoints: new Map() };
  }
  const pointsRead = async () => {
    if (!settings.ready) return null;
    try {
      const closed = gameweeks.filter((gameweek) => isSettledGameweek(gameweek.status));
      return await fantasyPointsForLeague(
        league.id,
        league.seasonId,
        // Negli scontri servono anche i punti di chi nel frattempo è uscito.
        calendarTeams(settings.rules.h2h, participants.map((participant) => participant.fantasyTeamId)),
        closed.map((gameweek) => ({ id: gameweek.id, number: gameweek.number })),
        parts,
        filed,
      );
    } catch (error) {
      void reportError("Lega: punti in classifica", error);
      return null;
    }
  };
  const [weekPoints, reads] = await Promise.all([
    pointsRead(),
    standingsReads(league.startMatchday, participants, gameweeks, now),
  ]);
  const rows = await standingsInApp(admin, league.startMatchday, participants, gameweeks, now, inPlay, {
    lateEntry: entryPolicy(settings.rules),
    phases: settings.rules.phases,
    goalBands: settings.rules.goalBands,
    calendar: settings.rules.h2h,
    weekPoints,
  }, false, reads);
  return { rows, weekPoints };
}

/** Chi ha schierato e da quando, e chi ancora aspetta: due letture a catena, a parte dal resto. */
async function standingsReads(
  startMatchday: number,
  participants: LeagueHubData["league"]["participants"],
  gameweeks: GameweekRow[],
  now: number,
) {
  const teamIds = participants.map((participant) => participant.fantasyTeamId);
  if (teamIds.length === 0 || gameweeks.length === 0) return null;
  const closed = gameweeks.filter((gameweek) => isSettledGameweek(gameweek.status));
  const [entries, saved] = await Promise.all([
    leagueEntries(teamIds, gameweeks).then(async (found) => ({
      ...found,
      waiting: await waitingEntries(
        teamIds,
        found.entryByTeam,
        gameweeks.map((gameweek) => ({ number: gameweek.number, deadlineAt: gameweek.deadline_at })),
        startMatchday,
        now,
      ),
    })),
    savedScores(teamIds, closed.map((gameweek) => gameweek.id), "fantasy_team_id, gameweek_id, total"),
  ]);
  return { ...entries, saved };
}

/** Le righe dei punteggi salvati. Una stagione intera supera le righe di una sola richiesta. */
async function savedScores(teamIds: string[], gameweekIds: string[], columns: string) {
  if (gameweekIds.length === 0) return { data: [] as Record<string, unknown>[], error: null };
  const admin = createAdminSupabase();
  return readAllChunks(teamIds, (ids, from, to) => admin
    .from("team_gameweek_scores")
    .select(columns)
    .in("fantasy_team_id", ids)
    .in("gameweek_id", gameweekIds)
    .order("fantasy_team_id")
    .order("gameweek_id")
    .range(from, to)
    .returns<Record<string, unknown>[]>());
}

async function standingsFromDatabase(
  admin: ReturnType<typeof createAdminSupabase>,
  leagueId: string,
  participants: LeagueHubData["league"]["participants"],
) {
  const { data, error } = await admin.rpc("league_standings", { p_league_id: leagueId });
  if (error) {
    if (/league_standings|could not find|schema cache|42883|PGRST202/i.test(error.message)) return null;
    throw new Error(error.message);
  }

  const names = new Map(participants.map((participant) => [participant.fantasyTeamId, participant]));
  const rows = ((data ?? []) as {
    fantasy_team_id: string;
    skipped_count: number;
    played_count: number;
    real_points: number | string;
    average_points: number | string | null;
    entry_points: number | string;
    total_points: number | string;
  }[]).flatMap((row) => {
    const participant = names.get(row.fantasy_team_id);
    if (!participant) return [];
    return [{
      rank: 0,
      fantasyTeamId: participant.fantasyTeamId,
      teamName: participant.teamName,
      displayName: participant.displayName,
      points: Number(row.total_points ?? 0),
      realPoints: Number(row.real_points ?? 0),
      fantasy: null,
      entryPoints: Number(row.entry_points ?? 0),
      // La funzione di riserva del database non dice da quale giornata.
      entryMatchday: null,
      played: Number(row.played_count ?? 0),
      skipped: Number(row.skipped_count ?? 0),
      average: row.average_points === null ? null : Number(row.average_points),
      best: null,
      ratedPlayers: null,
      onPitch: null,
    }];
  });
  return rankStandings(rows);
}

class MissingLiveColumns extends Error {}

async function liveStandingsFor(
  leagueId: string,
  official: StandingRow[],
  preview: Awaited<ReturnType<typeof loadPreview>>,
) {
  const settings = await readLeagueSettings(createAdminSupabase(), leagueId);
  // In diretta i fantapunti si sommano solo dove la classifica è a somma: non negli scontri
  // diretti e non nelle giornate di coppa, che restano fuori dalla classifica.
  if (!preview || weekScoreMode(settings.rules, preview.gameweekNumber) !== "sum") {
    return { rows: official.map((row) => ({ ...row })), ready: true };
  }
  const extra = new Map(preview.scores.map((score) => [score.fantasyTeamId, score]));
  return {
    rows: rankStandings(official.map((row) => {
      const score = extra.get(row.fantasyTeamId);
      // Penalità comprese: chi non ha formazione in una lega con penalità la prende già in diretta.
      const points = round2(row.points + (previewPoints(preview, row.fantasyTeamId) ?? 0));
      if (!score) return { ...row, points, ratedPlayers: null, onPitch: null };
      return {
        ...row,
        points,
        ratedPlayers: score.ratedPlayersCount,
        onPitch: score.onPitchCount,
      };
    })),
    ready: true,
  };
}

async function standingsInApp(
  admin: ReturnType<typeof createAdminSupabase>,
  startMatchday: number,
  participants: LeagueHubData["league"]["participants"],
  gameweeks: GameweekRow[],
  now: number,
  inPlay: Set<number>,
  options: StandingOptions,
  live = false,
  /** Le letture già fatte da chi chiama. */
  known: Awaited<ReturnType<typeof standingsReads>> = null,
): Promise<StandingRow[]> {
  const teamIds = participants.map((participant) => participant.fantasyTeamId);
  if (teamIds.length === 0 || gameweeks.length === 0) {
    return rankStandings(participants.map((participant) => emptyStanding(participant)));
  }

  // In classifica entrano solo le giornate calcolate: quella in corso, ancora a zero,
  // abbasserebbe la media e negli scontri diretti darebbe un pareggio a tutti.
  const closed = gameweeks.filter((gameweek) => isSettledGameweek(gameweek.status));
  const scoreIds = (live ? gameweeks.filter((gameweek) => gameweek.status !== "final") : closed).map((gameweek) => gameweek.id);
  const numberById = new Map(gameweeks.map((gameweek) => [gameweek.id, gameweek.number]));

  // Le letture già pronte valgono per la classifica ufficiale, non per quella in diretta.
  const ready = live ? null : known;
  const { entryByTeam, fielded } = ready ?? await leagueEntries(teamIds, gameweeks);

  type ScoreCell = { points: number; rated: number | null; onPitch: number | null; live: boolean };
  const scores = new Map<string, ScoreCell>();
  if (scoreIds.length > 0) {
    const columns = live
      ? "fantasy_team_id, gameweek_id, total, provisional_total, is_live, rated_players_count, on_pitch_count"
      : "fantasy_team_id, gameweek_id, total";
    const { data, error } = ready ? ready.saved : await savedScores(teamIds, scoreIds, columns);
    if (error) {
      if (live && /provisional_total|is_live|on_pitch_count|rated_players_count/i.test(error.message)) {
        throw new MissingLiveColumns(error.message);
      }
      throw new Error(error.message);
    }
    for (const row of data) {
      const record = row as unknown as {
        fantasy_team_id: string;
        gameweek_id: string;
        total: number | string | null;
        provisional_total?: number | string | null;
        is_live?: boolean;
        rated_players_count?: number | null;
        on_pitch_count?: number | null;
      };
      const isLive = Boolean(record.is_live);
      scores.set(`${record.fantasy_team_id}:${record.gameweek_id}`, {
        points: live && isLive ? Number(record.provisional_total ?? 0) : Number(record.total ?? 0),
        rated: record.rated_players_count ?? null,
        onPitch: record.on_pitch_count ?? null,
        live: isLive,
      });
    }
  }

  const liveWeekIds = new Set(
    [...scores.entries()].filter(([, cell]) => cell.live).map(([key]) => key.split(":")[1]),
  );
  const countedBase = live
    ? gameweeks.filter((gameweek) => gameweek.status !== "final" && (isLocked(gameweek, now, inPlay) || liveWeekIds.has(gameweek.id)))
    : closed;

  const badgeWeek = [...countedBase].reverse().find((gameweek) => gameweek.status !== "final") ?? null;

  const fantasyOf = (teamId: string, gameweekId: string) => {
    const key = `${teamId}:${gameweekId}`;
    if (options.weekPoints?.has(key)) return options.weekPoints.get(key) ?? 0;
    return scores.get(key)?.points ?? 0;
  };
  const modeOf = (gameweekNumber: number) => weekScoreMode({ phases: options.phases }, gameweekNumber);
  const seasonBase = countedBase.filter((gameweek) => {
    const mode = modeOf(gameweek.number);
    if (mode === "knockout") return false;
    return true;
  });
  const matchPoints = new Map<string, number>();
  if (!live) {
    for (const gameweek of seasonBase) {
      if (modeOf(gameweek.number) !== "head_to_head") continue;
      const fantasy = new Map(participants.map((participant) => [
        participant.fantasyTeamId,
        fantasyOf(participant.fantasyTeamId, gameweek.id),
      ]));
      // Chi è uscito resta l'avversario delle giornate già giocate.
      for (const teamId of calendarTeams(options.calendar, [])) {
        const known = options.weekPoints?.get(`${teamId}:${gameweek.id}`);
        if (known !== undefined && !fantasy.has(teamId)) fantasy.set(teamId, known);
      }
      const awarded = headToHeadPoints(
        participants.map((participant) => participant.fantasyTeamId),
        gameweek.number,
        fantasy,
        options.goalBands ?? undefined,
        options.calendar,
      );
      for (const [teamId, points] of awarded) matchPoints.set(`${teamId}:${gameweek.id}`, points);
    }
  }

  const pointsOf = (teamId: string, gameweekId: string) => {
    const key = `${teamId}:${gameweekId}`;
    const number = numberById.get(gameweekId) ?? 0;
    if (!live && modeOf(number) === "head_to_head") return matchPoints.get(key) ?? 0;
    if (!live && modeOf(number) === "knockout") return 0;
    return fantasyOf(teamId, gameweekId);
  };
  const waiting = ready?.waiting ?? await waitingEntries(
    teamIds,
    entryByTeam,
    gameweeks.map((gameweek) => ({ number: gameweek.number, deadlineAt: gameweek.deadline_at })),
    startMatchday,
    now,
  );
  const entryContext = { teamIds, entryByTeam, startMatchday, ...options.lateEntry, waiting };

  return rankStandings(participants.map((participant) => {
    const credit = entryCredit(entryContext, participant.fantasyTeamId, seasonBase, pointsOf);
    const { entry, skipped } = credit;
    const late = entry !== null;
    const counted = entry !== null
      ? seasonBase.filter((gameweek) => gameweek.number >= entry && fielded.has(`${participant.fantasyTeamId}:${gameweek.id}`))
      : seasonBase;
    const weekTotals = counted.map((gameweek) => pointsOf(participant.fantasyTeamId, gameweek.id));
    const realPoints = weekTotals.reduce((sum, value) => sum + value, 0);
    const best = weekTotals.length === 0 ? null : Math.max(...weekTotals);
    const fantasy = hasHeadToHead({ phases: options.phases })
      ? round2(counted.reduce((sum, gameweek) => sum + fantasyOf(participant.fantasyTeamId, gameweek.id), 0))
      : null;
    const badge = badgeWeek ? scores.get(`${participant.fantasyTeamId}:${badgeWeek.id}`) : undefined;
    const played = counted.length;
    const average = late ? credit.average : (played === 0 ? null : realPoints / played);
    const entryPoints = credit.points;
    const points = realPoints + entryPoints;
    return {
      ...emptyStanding(participant),
      points: round2(points),
      realPoints: round2(realPoints),
      fantasy,
      entryPoints: round2(entryPoints),
      entryMatchday: entry,
      played,
      skipped,
      average: average === null ? null : round2(average),
      best: best === null ? null : round2(best),
      ratedPlayers: live ? badge?.rated ?? null : null,
      onPitch: live ? badge?.onPitch ?? null : null,
    };
  }));
}

function emptyStanding(participant: LeagueHubData["league"]["participants"][number]): StandingRow {
  return {
    rank: 0,
    fantasyTeamId: participant.fantasyTeamId,
    teamName: participant.teamName,
    displayName: participant.displayName,
    points: 0,
    realPoints: 0,
    fantasy: null,
    entryPoints: 0,
    entryMatchday: null,
    played: 0,
    skipped: 0,
    average: null,
    best: null,
    ratedPlayers: null,
    onPitch: null,
  };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function rankStandings(rows: StandingRow[]) {
  const ranked = [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if ((b.fantasy ?? 0) !== (a.fantasy ?? 0)) return (b.fantasy ?? 0) - (a.fantasy ?? 0);
    if (b.realPoints !== a.realPoints) return b.realPoints - a.realPoints;
    return a.teamName.localeCompare(b.teamName, "it");
  });
  let lastKey = "";
  ranked.forEach((row, index) => {
    const key = `${row.points}:${row.fantasy ?? ""}:${row.realPoints}`;
    if (key !== lastKey) {
      row.rank = index + 1;
      lastKey = key;
    } else {
      row.rank = ranked[index - 1]?.rank ?? index + 1;
    }
  });
  return ranked;
}


/**
 * Salva la formazione con un controllo leggero: legge solo lega, giornate, stato delle partite
 * e rosa della squadra (le stesse regole di loadLeagueHub per «modificabile»), non classifiche,
 * formazioni degli altri o partite. Deadline, rosa e modulo li ricontrolla anche submit_lineup.
 */
export async function saveLeagueLineup(
  userId: string,
  leagueId: string,
  input: { gameweekId: string; playerIds: string[]; benchIds: string[]; captainId: string | null; viceId: string | null },
): Promise<SavedLineup> {
  const { assertWritesOpen } = await import("@/lib/server/maintenance");
  const [league] = await Promise.all([getLeagueDetail(userId, leagueId), assertWritesOpen()]);
  const team = teamOf(userId, league.participants);
  if (!team) throw httpError("Prima salva la rosa: la formazione usa quei calciatori.", 400);

  const admin = createAdminSupabase();
  const now = Date.now();
  const [catalog, gameweekQuery, matchState, stints] = await Promise.all([
    loadCatalog(league.seasonId),
    admin
      .from("gameweeks")
      .select("id, number, deadline_at, status")
      .eq("season_id", league.seasonId)
      .gte("number", league.startMatchday)
      .lte("number", league.endMatchday)
      .order("number", { ascending: true }),
    loadWeekMatchState(admin, league.seasonId, now),
    admin
      .from("roster_stints")
      .select("player_id, active_from_gameweek, active_until_gameweek")
      .eq("fantasy_team_id", team.id),
  ]);
  if (gameweekQuery.error) throw new Error(gameweekQuery.error.message);
  if (stints.error) throw new Error(stints.error.message);

  const rows = (gameweekQuery.data ?? []) as GameweekRow[];
  const week = rows.find((gameweek) => gameweek.id === input.gameweekId);
  if (!week) throw httpError("Questa giornata non è nel range della lega.", 400);
  const liveWeek = rows.find((gameweek) => weekUnderway(gameweek, now, matchState)) ?? null;
  const next = liveWeek ? null : rows.find((gameweek) => !isLocked(gameweek, now, matchState.inPlay)) ?? null;
  const locked = isLocked(week, now, matchState.inPlay);
  if (!next || next.id !== week.id || locked) {
    const underway = week.status !== "scored" && week.status !== "final" && locked;
    throw httpError(
      underway
        ? "Formazione bloccata. La giornata è in corso."
        : "La formazione si modifica solo prima della deadline, sulla giornata aperta.",
      409,
    );
  }

  const byId = new Map(catalog.players.map((player) => [player.id, player]));
  const roster = (stints.data ?? [])
    .filter((stint) => {
      const from = stint.active_from_gameweek as number;
      const until = stint.active_until_gameweek as number | null;
      return from <= week.number && (until === null || until >= week.number);
    })
    .map((stint) => byId.get(stint.player_id as string))
    .filter((player): player is CatalogPlayer => Boolean(player));

  const playerIds = [...new Set(input.playerIds)];
  const benchIds = [...new Set(input.benchIds)].filter((playerId) => !playerIds.includes(playerId));
  const issue = lineupSaveIssue(roster, { playerIds, benchIds, captainId: input.captainId, viceId: input.viceId });
  if (issue) throw httpError(issue, 400);

  const viceId = input.viceId;
  const error = await submitLineupSerialized(admin, {
    p_fantasy_team_id: team.id,
    p_gameweek_id: input.gameweekId,
    p_player_ids: playerIds,
    p_captain_id: input.captainId,
    p_vice_captain_id: viceId,
    p_bench_ids: benchIds,
  });
  if (error) {
    if (LINEUP_LOCK_CODES.has(error.code ?? "")) {
      throw httpError("Un altro salvataggio della stessa formazione non era ancora finito. Riprova tra un attimo.", 409);
    }
    if (/p_bench_ids|is_starter|schema cache/i.test(error.message)) {
      throw httpError("Per salvare la panchina riesegui submit_lineup in league_hub.sql.", 409);
    }
    throw new Error(error.message);
  }

  // submit_lineup scrive già saved_at nella stessa transazione. Qui si legge soltanto: un
  // aggiornamento a parte prenderebbe i blocchi in ordine inverso (prima la formazione, poi la
  // squadra) e con due salvataggi quasi insieme il database ne annullerebbe uno per stallo.
  const stamped = await admin
    .from("lineups")
    .select("saved_at")
    .eq("fantasy_team_id", team.id)
    .eq("gameweek_id", input.gameweekId)
    .maybeSingle();
  if (stamped.error) void reportError("Formazione: orario del salvataggio", stamped.error);

  return {
    lineup: { playerIds, benchIds, captainId: input.captainId, viceId },
    savedAt: (stamped.data?.saved_at as string | null | undefined) ?? null,
  };
}
