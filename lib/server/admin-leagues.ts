// Area superadmin, sezione «Leghe»: tutto quello che qui si legge o si cambia riguarda una sola lega.
// Chi chiama deve aver già controllato che l'utente sia super admin.

import {
  canUndo,
  interventionList,
  LEAGUE_ACTIONS,
  lineupSignature,
  lineupWeeks,
  pickCurrentWeek,
  pickOfSlots,
  weekScored,
  type DirectoryLeague,
  type InterventionDetail,
  type InterventionRow,
  type LeagueAction,
  type LeaguePageData,
  type LeagueState,
  type LeagueTeam,
  type LeagueWeek,
  type LineupDraft,
  type LineupSnapshot,
} from "@/lib/admin-leagues";
import { randomUUID } from "node:crypto";
import { alphabeticalOfficeLineup, carryLineup, lineupSaveIssue } from "@/lib/formations";
import { adjustmentIssue, adjustmentOf, parsePointAdjustments, type PointAdjustment } from "@/lib/point-adjustments";
import { gameModeOf, parseLeagueRules, startedChampionship } from "@/lib/league-rules";
import { publicHandle } from "@/lib/public-name";
import { loadAdminLeagues } from "@/lib/server/admin-area";
import { writeAdminAudit } from "@/lib/server/audit";
import { getCurrentSeason, loadCatalog } from "@/lib/server/catalog";
import { freezeH2hCalendars } from "@/lib/server/h2h-calendar";
import { fitDirectCups, keepCupBrackets } from "@/lib/server/cup-freeze";
import { reportIfTechnical } from "@/lib/server/error-report";
import { leagueTeamIds } from "@/lib/server/league-members";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";
import { scoreOfficialGameweek } from "@/lib/server/live-score";
import { removeParticipant, updateLeague } from "@/lib/server/leagues";
import { readAllChunks } from "@/lib/server/read-all";
import { markLeagueStandingsStale } from "@/lib/server/standings-stale";
import { createAdminSupabase } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminSupabase>;

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

/** Nell'area admin il nome si vede com'è, anche se non è un nome pubblico. */
const personName = (displayName: unknown) => publicHandle(String(displayName ?? "")) || String(displayName ?? "").trim() || "Senza nome";

const toWeek = (row: { id: unknown; number: unknown; status: unknown; deadline_at: unknown }): LeagueWeek => ({
  id: String(row.id),
  number: Number(row.number),
  status: String(row.status),
  deadlineAt: String(row.deadline_at),
});

async function readNames(admin: Admin, userIds: string[]) {
  const { data, error } = await readAllChunks([...new Set(userIds.filter(Boolean))], (ids, from, to) => admin
    .from("profiles")
    .select("id, display_name")
    .in("id", ids)
    .order("id")
    .range(from, to));
  if (error) throw new Error(error.message);
  return new Map(data.map((row) => [row.id as string, personName(row.display_name)]));
}

async function readDelegateIds(admin: Admin, leagueId: string) {
  const { data, error } = await admin.from("league_delegates").select("user_id").eq("league_id", leagueId);
  if (error) {
    if (/league_delegates|schema cache|could not find/i.test(error.message)) return [] as string[];
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => row.user_id as string);
}

/** L'elenco delle leghe della stagione, con quello che serve per cercarle e capire se vanno guardate. */
export async function loadLeagueDirectory(): Promise<{ week: LeagueWeek | null; leagues: DirectoryLeague[] }> {
  const data = await loadAdminLeagues();
  const admin = createAdminSupabase();
  const extra = await readAllChunks(data.leagues.map((league) => league.id), (ids, from, to) => admin
    .from("private_leagues")
    .select("id, join_code, owner_user_id, start_matchday, end_matchday")
    .in("id", ids)
    .order("id")
    .range(from, to));
  if (extra.error) throw new Error(extra.error.message);
  const byId = new Map(extra.data.map((row) => [row.id as string, row]));
  const names = await readNames(admin, extra.data.map((row) => row.owner_user_id as string));
  return {
    week: data.week ? toWeek(data.week) : null,
    leagues: data.leagues.map((league) => {
      const row = byId.get(league.id);
      return {
        ...league,
        joinCode: String(row?.join_code ?? ""),
        ownerName: names.get(String(row?.owner_user_id ?? "")) ?? "Senza nome",
        from: Number(row?.start_matchday ?? 1) || 1,
        to: Number(row?.end_matchday ?? 38) || 38,
      };
    }),
  };
}

const SEARCH_LIMIT = 100;

/** Cerca tra squadre e persone: per ogni lega trovata, perché è stata trovata. */
export async function searchLeaguesByPeople(query: string): Promise<Record<string, string[]>> {
  // `*` e `%` valgono «qualunque testo»: qui sono lettere come le altre.
  const term = query.trim().replace(/\*/g, "").slice(0, 60);
  if (term.length < 2) return {};
  const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  const admin = createAdminSupabase();
  const season = await getCurrentSeason(admin);
  const [teams, byName, byEmail] = await Promise.all([
    admin.from("fantasy_teams").select("id, name, user_id").eq("season_id", season.id).ilike("name", like).order("id").limit(SEARCH_LIMIT),
    admin.from("profiles").select("id, display_name").ilike("display_name", like).order("id").limit(SEARCH_LIMIT),
    admin.from("profiles").select("id, display_name").ilike("email", like).order("id").limit(SEARCH_LIMIT),
  ]);
  const failed = [teams, byName, byEmail].find((part) => part.error);
  if (failed?.error) throw new Error(failed.error.message);

  const people = new Map([...(byName.data ?? []), ...(byEmail.data ?? [])].map((row) => [row.id as string, personName(row.display_name)]));
  const theirs = await readAllChunks([...people.keys()], (ids, from, to) => admin
    .from("fantasy_teams")
    .select("id, user_id")
    .eq("season_id", season.id)
    .in("user_id", ids)
    .order("id")
    .range(from, to));
  if (theirs.error) throw new Error(theirs.error.message);

  const why = new Map<string, string[]>();
  const add = (teamId: string, label: string) => why.set(teamId, [...(why.get(teamId) ?? []), label]);
  for (const team of teams.data ?? []) add(team.id as string, `squadra ${String(team.name)}`);
  for (const team of theirs.data) add(team.id as string, `partecipa ${people.get(team.user_id as string) ?? ""}`.trim());

  const members = await readAllChunks([...why.keys()], (ids, from, to) => admin
    .from("private_league_members")
    .select("private_league_id, fantasy_team_id")
    .in("fantasy_team_id", ids)
    .order("fantasy_team_id")
    .range(from, to));
  if (members.error) throw new Error(members.error.message);
  const found: Record<string, string[]> = {};
  for (const row of members.data) {
    const leagueId = row.private_league_id as string;
    found[leagueId] = [...new Set([...(found[leagueId] ?? []), ...(why.get(row.fantasy_team_id as string) ?? [])])].slice(0, 2);
  }
  return found;
}

async function readLeague(admin: Admin, leagueId: string) {
  const { data, error } = await admin
    .from("private_leagues")
    .select("id, name, join_code, season_id, owner_user_id, start_matchday, end_matchday, is_sandbox, settings, competition_format")
    .eq("id", leagueId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

type LeagueRecord = NonNullable<Awaited<ReturnType<typeof readLeague>>>;

async function readTeams(admin: Admin, leagueId: string) {
  const ids = await leagueTeamIds(admin, leagueId);
  const { data, error } = await readAllChunks(ids, (part, from, to) => admin
    .from("fantasy_teams")
    .select("id, name, user_id")
    .in("id", part)
    .order("id")
    .range(from, to));
  if (error) throw new Error(error.message);
  return data.map((row) => ({ id: row.id as string, name: String(row.name ?? "Squadra"), userId: row.user_id as string }));
}

const HISTORY_SHOWN = 60;

async function readHistory(admin: Admin, leagueId: string): Promise<{ rows: InterventionRow[]; ready: boolean }> {
  try {
    const listed = await admin
      .from("admin_audit_logs")
      .select("id, admin_id, action, detail, created_at")
      .eq("target_type", "league")
      .eq("target_id", leagueId)
      .order("created_at", { ascending: false })
      .limit(HISTORY_SHOWN);
    if (listed.error) throw new Error(listed.error.message);
    const rows = listed.data ?? [];
    const admins = await readNames(admin, rows.map((row) => row.admin_id as string));
    const details = rows.map((row) => ({ ...((row.detail ?? {}) as InterventionDetail) }));
    // Le espulsioni fatte dalla schermata di lega salvano solo il codice della squadra.
    const unnamed = details.filter((detail) => detail.fantasyTeamId && !detail.teamName);
    if (unnamed.length > 0) {
      const teams = await admin.from("fantasy_teams").select("id, name, user_id").in("id", unnamed.map((detail) => detail.fantasyTeamId as string));
      if (teams.error) throw new Error(teams.error.message);
      for (const detail of unnamed) {
        const team = (teams.data ?? []).find((row) => row.id === detail.fantasyTeamId);
        if (!team) continue;
        detail.teamName = String(team.name);
        detail.userId ??= team.user_id as string;
      }
    }
    return {
      ready: true,
      rows: rows.map((row, position) => ({
        id: row.id as string,
        action: row.action as string,
        createdAt: row.created_at as string,
        adminName: admins.get(row.admin_id as string) ?? "Admin",
        detail: details[position],
      })),
    };
  } catch (error) {
    // Senza storico la lega si gestisce lo stesso.
    reportIfTechnical("Admin Leghe: interventi fatti", error);
    return { rows: [], ready: false };
  }
}

async function stateOf(
  admin: Admin,
  league: LeagueRecord,
  delegateIds: string[],
  teams: { id: string; userId: string }[],
  history: InterventionRow[],
): Promise<LeagueState> {
  const lineups: Record<string, string> = {};
  const entered = history.filter((row) => row.action === LEAGUE_ACTIONS.lineup && row.detail.fantasyTeamId && row.detail.gameweekId);
  if (entered.length > 0) {
    const weeks = await admin.from("gameweeks").select("id, status").in("id", [...new Set(entered.map((row) => row.detail.gameweekId as string))]);
    if (weeks.error) throw new Error(weeks.error.message);
    // A giornata definitiva la formazione non si tocca più.
    const open = new Set((weeks.data ?? []).filter((week) => week.status !== "final").map((week) => week.id as string));
    for (const row of entered) {
      const key = `${row.detail.fantasyTeamId}:${row.detail.gameweekId}`;
      if (key in lineups || !open.has(row.detail.gameweekId as string)) continue;
      const current = await readLineup(admin, row.detail.fantasyTeamId as string, row.detail.gameweekId as string);
      if (current) lineups[key] = lineupSignature(pickOfSlots(current.slots));
    }
  }
  return {
    joinCode: String(league.join_code),
    delegateIds,
    memberTeamIds: teams.map((team) => team.id),
    memberUserIds: teams.map((team) => team.userId),
    adjustmentIds: parseLeagueRules(league.settings, league.competition_format).pointAdjustments.map((item) => item.id),
    lineups,
  };
}

async function readLineup(admin: Admin, teamId: string, gameweekId: string): Promise<(LineupSnapshot & { id: string }) | null> {
  const found = await admin
    .from("lineups")
    .select("id, origin, status, saved_at")
    .eq("fantasy_team_id", teamId)
    .eq("gameweek_id", gameweekId)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  if (!found.data) return null;
  const slots = await admin
    .from("lineup_slots")
    .select("player_id, is_captain, is_vice_captain, is_starter, slot_order")
    .eq("lineup_id", found.data.id as string)
    .order("slot_order");
  if (slots.error) throw new Error(slots.error.message);
  return {
    id: String(found.data.id),
    origin: found.data.origin === "office" ? "office" : "user",
    status: String(found.data.status ?? "locked"),
    savedAt: (found.data.saved_at as string | null) ?? null,
    slots: (slots.data ?? []).map((slot) => ({
      playerId: slot.player_id as string,
      captain: Boolean(slot.is_captain),
      vice: Boolean(slot.is_vice_captain),
      starter: slot.is_starter !== false,
      order: Number(slot.slot_order ?? 0),
    })),
  };
}

export async function loadLeaguePage(leagueId: string): Promise<LeaguePageData | null> {
  const admin = createAdminSupabase();
  const league = await readLeague(admin, leagueId);
  if (!league) return null;
  const [weeksQuery, teams, delegateIds, history] = await Promise.all([
    admin.from("gameweeks").select("id, number, status, deadline_at").eq("season_id", league.season_id as string).order("number"),
    readTeams(admin, leagueId),
    readDelegateIds(admin, leagueId),
    readHistory(admin, leagueId),
  ]);
  if (weeksQuery.error) throw new Error(weeksQuery.error.message);
  const allWeeks = (weeksQuery.data ?? []).map(toWeek);
  const week = pickCurrentWeek(allWeeks);
  const from = Number(league.start_matchday ?? 1) || 1;
  const to = Number(league.end_matchday ?? 38) || 38;

  const saved = new Map<string, { origin: "user" | "office"; savedAt: string | null }>();
  if (week && teams.length > 0) {
    const lineups = await readAllChunks(teams.map((team) => team.id), (ids, start, end) => admin
      .from("lineups")
      .select("fantasy_team_id, saved_at, origin")
      .eq("gameweek_id", week.id)
      .in("fantasy_team_id", ids)
      .order("id")
      .range(start, end));
    if (lineups.error) throw new Error(lineups.error.message);
    for (const row of lineups.data) {
      saved.set(row.fantasy_team_id as string, {
        origin: row.origin === "office" ? "office" : "user",
        savedAt: (row.saved_at as string | null) ?? null,
      });
    }
  }

  const ownerId = String(league.owner_user_id);
  const names = await readNames(admin, [ownerId, ...delegateIds, ...teams.map((team) => team.userId)]);
  const rules = parseLeagueRules(league.settings, league.competition_format);
  const rows: LeagueTeam[] = teams.map((team) => ({
    ...team,
    person: names.get(team.userId) ?? "Senza nome",
    origin: saved.get(team.id)?.origin ?? null,
    savedAt: saved.get(team.id)?.savedAt ?? null,
  }));
  // Prima chi non ha consegnato.
  rows.sort((left, right) => Number(left.origin === "user") - Number(right.origin === "user") || left.name.localeCompare(right.name, "it"));

  return {
    id: String(league.id),
    name: String(league.name),
    joinCode: String(league.join_code),
    sandbox: Boolean(league.is_sandbox),
    format: gameModeOf(rules),
    from,
    to,
    enrollment: rules.enrollment,
    visibility: rules.visibility,
    maxMembers: rules.maxMembers,
    owner: { userId: ownerId, name: names.get(ownerId) ?? "Senza nome" },
    delegates: delegateIds.filter((id) => id !== ownerId).map((id) => ({ userId: id, name: names.get(id) ?? "Senza nome" })),
    teams: rows,
    week,
    weeks: allWeeks.filter((item) => item.number >= from && item.number <= to),
    interventions: interventionList(history.rows, await stateOf(admin, league, delegateIds, teams, history.rows)),
    historyReady: history.ready,
  };
}

/** I punti di una giornata con le regole di quella lega: gli stessi della sua classifica. */
export async function loadLeagueWeekPoints(leagueId: string, gameweekId: string) {
  const admin = createAdminSupabase();
  const league = await readLeague(admin, leagueId);
  if (!league) throw httpError("Lega non trovata.", 404);
  const week = await admin
    .from("gameweeks")
    .select("id, number")
    .eq("id", gameweekId)
    .eq("season_id", league.season_id as string)
    .maybeSingle();
  if (week.error) throw new Error(week.error.message);
  if (!week.data) throw httpError("Giornata non trovata in questa stagione.", 404);
  const teamIds = await leagueTeamIds(admin, leagueId);
  const points = await fantasyPointsForLeague(leagueId, String(league.season_id), teamIds, [{ id: gameweekId, number: Number(week.data.number) }]);
  const { pointAdjustments } = parseLeagueRules(league.settings, league.competition_format);
  return {
    scores: teamIds.flatMap((teamId) => {
      const total = points.get(`${teamId}:${gameweekId}`);
      if (total === undefined) return [];
      return [{ fantasyTeamId: teamId, total, correction: adjustmentOf(pointAdjustments, teamId, Number(week.data!.number)).points }];
    }),
  };
}

async function readCurrent(admin: Admin, leagueId: string) {
  const league = await readLeague(admin, leagueId);
  if (!league) throw httpError("Lega non trovata.", 404);
  if (league.is_sandbox) throw httpError("La lega di prova si gestisce dal Collaudo.", 409);
  const [teams, delegateIds] = await Promise.all([readTeams(admin, leagueId), readDelegateIds(admin, leagueId)]);
  return { league, teams, delegateIds };
}

/** Rimette una squadra tolta: solo se il suo posto è ancora libero. */
async function restoreTeam(admin: Admin, leagueId: string, fantasyTeamId: string) {
  const { league, teams } = await readCurrent(admin, leagueId);
  const team = await admin.from("fantasy_teams").select("id, user_id, season_id").eq("id", fantasyTeamId).maybeSingle();
  if (team.error) throw new Error(team.error.message);
  if (!team.data || team.data.season_id !== league.season_id) throw httpError("Quella squadra non esiste più.", 409);
  if (teams.some((item) => item.userId === team.data!.user_id)) {
    throw httpError("Quella persona è già rientrata nella lega.", 409);
  }
  const elsewhere = await admin.from("private_league_members").select("private_league_id").eq("fantasy_team_id", fantasyTeamId);
  if (elsewhere.error) throw new Error(elsewhere.error.message);
  if ((elsewhere.data ?? []).length > 0) throw httpError("Quella squadra ora gioca in un'altra lega: non si può rimettere.", 409);
  const rules = parseLeagueRules(league.settings, league.competition_format);
  if (rules.enrollment === "closed" && rules.maxMembers !== null && teams.length >= rules.maxMembers) {
    throw httpError("La lega è piena: aumenta i posti nelle impostazioni e riprova.", 409);
  }
  if (startedChampionship(rules) && !rules.h2h.started?.teams.includes(fantasyTeamId)) {
    throw httpError("Il campionato è già iniziato senza quella squadra: non si può aggiungere.", 409);
  }
  await freezeH2hCalendars(admin, [leagueId]);
  await keepCupBrackets(admin, [leagueId]);
  const inserted = await admin.from("private_league_members").insert({ private_league_id: leagueId, fantasy_team_id: fantasyTeamId });
  if (inserted.error) throw new Error(inserted.error.message);
  await fitDirectCups(admin, [leagueId]);
  await markLeagueStandingsStale([leagueId]);
}

async function undoIntervention(adminId: string, leagueId: string, entryId: string) {
  const admin = createAdminSupabase();
  const history = await readHistory(admin, leagueId);
  if (!history.ready) throw httpError("Lo storico non si legge: riprova tra poco.", 503);
  const entry = history.rows.find((row) => row.id === entryId);
  if (!entry) throw httpError("Intervento non trovato.", 404);
  if (history.rows.some((row) => row.action === LEAGUE_ACTIONS.undo && row.detail.of === entryId)) {
    throw httpError("Questo intervento è già stato annullato.", 409);
  }
  const current = await readCurrent(admin, leagueId);
  if (!canUndo(entry, await stateOf(admin, current.league, current.delegateIds, current.teams, history.rows.filter((row) => row.id === entryId)))) {
    throw httpError("Nel frattempo le cose sono cambiate: non si può più annullare.", 409);
  }
  const { detail } = entry;
  if (entry.action === LEAGUE_ACTIONS.grant) {
    await updateLeague(adminId, leagueId, { revokeDelegateUserId: detail.userId });
  } else if (entry.action === LEAGUE_ACTIONS.revoke) {
    await updateLeague(adminId, leagueId, { grantDelegateUserId: detail.userId });
  } else if (entry.action === LEAGUE_ACTIONS.code) {
    const restored = await admin.from("private_leagues").update({ join_code: detail.from }).eq("id", leagueId);
    if (restored.error) {
      if (restored.error.code === "23505") throw httpError("Il vecchio codice ora è di un'altra lega.", 409);
      throw new Error(restored.error.message);
    }
  } else if (entry.action === LEAGUE_ACTIONS.points) {
    await writeAdjustments(admin, current.league, (list) => list.filter((item) => item.id !== detail.adjustmentId));
  } else if (entry.action === LEAGUE_ACTIONS.lineup) {
    await restoreLineup(admin, leagueId, detail.fantasyTeamId as string, detail.gameweekId as string, detail.before ?? null);
  } else {
    await restoreTeam(admin, leagueId, detail.fantasyTeamId as string);
    if (detail.wasAdmin && detail.userId) await updateLeague(adminId, leagueId, { grantDelegateUserId: detail.userId });
  }
  await writeAdminAudit(adminId, {
    action: LEAGUE_ACTIONS.undo,
    targetType: "league",
    targetId: leagueId,
    detail: { of: entryId },
  });
}

/** Cambia solo le correzioni: le altre impostazioni della lega restano scritte com'erano. */
async function writeAdjustments(admin: Admin, league: LeagueRecord, change: (list: PointAdjustment[]) => PointAdjustment[]) {
  // Una correzione non deve cambiare chi è in coppa; poi si rilegge ciò che è scritto adesso.
  await keepCupBrackets(admin, [String(league.id)]);
  const fresh = await admin.from("private_leagues").select("settings").eq("id", String(league.id)).maybeSingle();
  if (fresh.error) throw new Error(fresh.error.message);
  const settings = fresh.data?.settings && typeof fresh.data.settings === "object" ? fresh.data.settings as Record<string, unknown> : {};
  const next = change(parsePointAdjustments(settings.pointAdjustments));
  const saved = await admin.from("private_leagues").update({ settings: { ...settings, pointAdjustments: next } }).eq("id", String(league.id));
  if (saved.error) throw new Error(saved.error.message);
  await markLeagueStandingsStale([String(league.id)]);
}

/** La squadra e la giornata su cui si interviene: tutte e due di questa lega. */
async function readTarget(admin: Admin, league: LeagueRecord, teams: { id: string; name: string }[], teamId: string, gameweekId: string) {
  const team = teams.find((item) => item.id === teamId);
  if (!team) throw httpError("Quella squadra non è nella lega.", 404);
  const found = await admin
    .from("gameweeks")
    .select("id, number, status, deadline_at")
    .eq("id", gameweekId)
    .eq("season_id", league.season_id as string)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  if (!found.data) throw httpError("Giornata non trovata in questa stagione.", 404);
  const week = toWeek(found.data);
  const from = Number(league.start_matchday ?? 1) || 1;
  const to = Number(league.end_matchday ?? 38) || 38;
  if (week.number < from || week.number > to) throw httpError("Questa giornata non fa parte della lega.", 409);
  return { team, week };
}

/** Come `readTarget`, con i controlli in più per toccare una formazione. */
async function readLineupTarget(admin: Admin, league: LeagueRecord, teams: { id: string; name: string }[], teamId: string, gameweekId: string) {
  const target = await readTarget(admin, league, teams, teamId, gameweekId);
  if (target.week.status === "final") throw httpError("La giornata è definitiva: la formazione non si cambia più. Puoi correggere il punteggio.", 409);
  if (lineupWeeks([target.week], Date.now()).length === 0) throw httpError("La giornata è ancora aperta: la formazione la salva il giocatore.", 409);
  const shared = await admin.from("private_league_members").select("private_league_id").eq("fantasy_team_id", teamId);
  if (shared.error) throw new Error(shared.error.message);
  if ((shared.data ?? []).length > 1) throw httpError("Questa squadra gioca in più leghe: da qui non si può cambiare.", 409);
  return target;
}

/** La rosa di una squadra in una giornata, con le stesse regole di quando salva il giocatore. */
async function rosterOfTeam(admin: Admin, seasonId: string, teamId: string, matchday: number) {
  const [catalog, stints] = await Promise.all([
    loadCatalog(seasonId),
    admin.from("roster_stints").select("player_id, active_from_gameweek, active_until_gameweek").eq("fantasy_team_id", teamId),
  ]);
  if (stints.error) throw new Error(stints.error.message);
  const byId = new Map(catalog.players.map((player) => [player.id, player]));
  const seen = new Set<string>();
  return (stints.data ?? []).flatMap((stint) => {
    const from = Number(stint.active_from_gameweek);
    const until = stint.active_until_gameweek == null ? null : Number(stint.active_until_gameweek);
    const player = byId.get(stint.player_id as string);
    if (!player || seen.has(player.id) || from > matchday || (until !== null && until < matchday)) return [];
    seen.add(player.id);
    return [player];
  });
}

/** La formazione da cui partire: quella già scritta per la giornata, l'ultima precedente, oppure una proposta. */
export async function loadLineupDraft(leagueId: string, teamId: string, gameweekId: string): Promise<LineupDraft> {
  const admin = createAdminSupabase();
  const { league, teams } = await readCurrent(admin, leagueId);
  const { week } = await readLineupTarget(admin, league, teams, teamId, gameweekId);
  const roster = await rosterOfTeam(admin, String(league.season_id), teamId, week.number);
  if (roster.length === 0) throw httpError("Questa squadra non ha una rosa in questa giornata.", 409);

  let source: LineupDraft["source"] = "auto";
  let sourceMatchday: number | null = null;
  let base = await readLineup(admin, teamId, week.id);
  if (base) source = base.origin === "office" ? "office" : "saved";
  else {
    const earlier = await admin.from("gameweeks").select("id, number").eq("season_id", league.season_id as string).lt("number", week.number);
    if (earlier.error) throw new Error(earlier.error.message);
    const numbers = new Map((earlier.data ?? []).map((row) => [row.id as string, Number(row.number)]));
    const previous = numbers.size === 0
      ? { data: [], error: null }
      : await admin.from("lineups").select("gameweek_id").eq("fantasy_team_id", teamId).in("gameweek_id", [...numbers.keys()]);
    if (previous.error) throw new Error(previous.error.message);
    const latest = (previous.data ?? []).map((row) => row.gameweek_id as string).sort((left, right) => numbers.get(right)! - numbers.get(left)!)[0];
    if (latest) {
      base = await readLineup(admin, teamId, latest);
      if (base) {
        source = "previous";
        sourceMatchday = numbers.get(latest) ?? null;
      }
    }
  }
  // Riportata sulla rosa di quella giornata: chi non c'è più esce, e nessuno resta fuori.
  const carried = base ? carryLineup(roster, pickOfSlots(base.slots)) : null;
  const office = carried ? null : alphabeticalOfficeLineup(roster.map((player) => ({ id: player.id, role: player.role, name: player.fullName })));
  const pick = carried ?? (office ? { playerIds: office.starterIds, benchIds: office.benchIds, captainId: office.captainId, viceId: office.viceId } : null);
  if (!pick) throw httpError("Con questa rosa non si compone una formazione.", 409);
  if (!carried) {
    source = "auto";
    sourceMatchday = null;
  }
  return {
    gameweekId: week.id,
    matchday: week.number,
    roster: roster.map((player) => ({ id: player.id, name: player.fullName, role: player.role, club: player.clubShort || player.clubName })),
    pick: { playerIds: pick.playerIds, benchIds: pick.benchIds, captainId: pick.captainId, viceId: pick.viceId },
    source,
    sourceMatchday,
  };
}

async function replaceSlots(admin: Admin, lineupId: string, slots: LineupSnapshot["slots"]) {
  const removed = await admin.from("lineup_slots").delete().eq("lineup_id", lineupId);
  if (removed.error) throw new Error(removed.error.message);
  if (slots.length === 0) return;
  const inserted = await admin.from("lineup_slots").insert(slots.map((slot) => ({
    lineup_id: lineupId,
    player_id: slot.playerId,
    is_captain: slot.captain,
    is_vice_captain: slot.vice,
    is_starter: slot.starter,
    slot_order: slot.order,
  })));
  if (inserted.error) throw new Error(inserted.error.message);
}

/** Scrive la formazione di una squadra. Se i calciatori non entrano, rimette quelli di prima. */
async function writeLineup(admin: Admin, teamId: string, gameweekId: string, next: LineupSnapshot) {
  const before = await readLineup(admin, teamId, gameweekId);
  const row = { origin: next.origin, status: next.status, saved_at: next.savedAt };
  const id = before?.id ?? randomUUID();
  const saved = before
    ? await admin.from("lineups").update(row).eq("id", id)
    : await admin.from("lineups").insert({ id, fantasy_team_id: teamId, gameweek_id: gameweekId, ...row });
  if (saved.error) throw new Error(saved.error.message);
  try {
    await replaceSlots(admin, id, next.slots);
  } catch (error) {
    // Una formazione vuota varrebbe zero: si torna com'era.
    if (before) await replaceSlots(admin, id, before.slots);
    else await admin.from("lineups").delete().eq("id", id);
    throw error;
  }
}

/** A giornata calcolata, i punteggi salvati di quella squadra vanno rifatti. */
async function rescoreTeam(admin: Admin, teamId: string, gameweekId: string) {
  const week = await admin.from("gameweeks").select("status").eq("id", gameweekId).maybeSingle();
  if (week.error) throw new Error(week.error.message);
  if (!weekScored(String(week.data?.status ?? ""))) return;
  await scoreOfficialGameweek(gameweekId, { allowRewrite: true, teamIds: [teamId] });
}

async function restoreLineup(admin: Admin, leagueId: string, teamId: string, gameweekId: string, before: LineupSnapshot | null) {
  if (before) await writeLineup(admin, teamId, gameweekId, before);
  else {
    const current = await readLineup(admin, teamId, gameweekId);
    if (current) {
      await replaceSlots(admin, current.id, []);
      const removed = await admin.from("lineups").delete().eq("id", current.id);
      if (removed.error) throw new Error(removed.error.message);
    }
    for (const table of ["team_gameweek_scores", "lineup_player_scores"]) {
      const cleared = await admin.from(table).delete().eq("fantasy_team_id", teamId).eq("gameweek_id", gameweekId);
      if (cleared.error) throw new Error(cleared.error.message);
    }
  }
  await markLeagueStandingsStale([leagueId]);
  await rescoreTeam(admin, teamId, gameweekId);
}

export async function runLeagueAction(adminId: string, leagueId: string, action: LeagueAction) {
  if (action.type === "undo") return undoIntervention(adminId, leagueId, action.entryId);

  const admin = createAdminSupabase();
  const { league, teams, delegateIds } = await readCurrent(admin, leagueId);
  const record = (name: string, detail: InterventionDetail) => writeAdminAudit(adminId, {
    action: name,
    targetType: "league",
    targetId: leagueId,
    detail,
  });
  const nameOf = async (userId: string) => (await readNames(admin, [userId])).get(userId) ?? "Senza nome";

  if (action.type === "code") {
    const updated = await updateLeague(adminId, leagueId, { regenerateCode: true });
    return record(LEAGUE_ACTIONS.code, { from: String(league.join_code), to: updated.joinCode });
  }
  if (action.type === "grant") {
    if (action.userId === league.owner_user_id) throw httpError("Ha creato la lega: è già admin.", 409);
    if (delegateIds.includes(action.userId)) throw httpError("È già admin della lega.", 409);
    await updateLeague(adminId, leagueId, { grantDelegateUserId: action.userId });
    return record(LEAGUE_ACTIONS.grant, { userId: action.userId, name: await nameOf(action.userId) });
  }
  if (action.type === "revoke") {
    if (!delegateIds.includes(action.userId)) throw httpError("Non è tra gli admin della lega.", 409);
    await updateLeague(adminId, leagueId, { revokeDelegateUserId: action.userId });
    return record(LEAGUE_ACTIONS.revoke, { userId: action.userId, name: await nameOf(action.userId) });
  }
  if (action.type === "expel") {
    const team = teams.find((item) => item.id === action.fantasyTeamId);
    if (!team) throw httpError("Quella squadra non è nella lega.", 404);
    if (team.userId === league.owner_user_id) throw httpError("Chi ha creato la lega non si può togliere.", 409);
    const wasAdmin = delegateIds.includes(team.userId);
    // Prima i permessi: senza, chi è tolto resterebbe admin della lega.
    if (wasAdmin) await updateLeague(adminId, leagueId, { revokeDelegateUserId: team.userId });
    await removeParticipant(adminId, leagueId, team.id);
    return record(LEAGUE_ACTIONS.expel, { fantasyTeamId: team.id, teamName: team.name, userId: team.userId, wasAdmin });
  }
  if (action.type === "points") {
    const issue = adjustmentIssue(action.points, action.reason);
    if (issue) throw httpError(issue, 400);
    const { team, week } = await readTarget(admin, league, teams, action.fantasyTeamId, action.gameweekId);
    if (!weekScored(week.status)) throw httpError("Si corregge solo una giornata già calcolata.", 409);
    const counted = await fantasyPointsForLeague(leagueId, String(league.season_id), teams.map((item) => item.id), [{ id: week.id, number: week.number }]);
    if (!counted.has(`${team.id}:${week.id}`)) throw httpError("In quella giornata la squadra non ha un punteggio da correggere.", 409);
    const adjustment = { id: randomUUID(), teamId: team.id, matchday: week.number, points: Number(action.points), reason: action.reason.trim() };
    await writeAdjustments(admin, league, (list) => [...list, adjustment]);
    return record(LEAGUE_ACTIONS.points, {
      fantasyTeamId: team.id,
      teamName: team.name,
      matchday: week.number,
      gameweekId: week.id,
      adjustmentId: adjustment.id,
      points: adjustment.points,
      reason: adjustment.reason,
    });
  }
  if (action.type === "lineup") {
    const { team, week } = await readLineupTarget(admin, league, teams, action.fantasyTeamId, action.gameweekId);
    const roster = await rosterOfTeam(admin, String(league.season_id), team.id, week.number);
    const playerIds = [...new Set(Array.isArray(action.playerIds) ? action.playerIds : [])];
    const benchIds = [...new Set(Array.isArray(action.benchIds) ? action.benchIds : [])].filter((id) => !playerIds.includes(id));
    const pick = { playerIds, benchIds, captainId: action.captainId, viceId: action.viceId };
    // Le stesse regole di quando salva il giocatore.
    const issue = lineupSaveIssue(roster, pick);
    if (issue) throw httpError(issue, 400);
    const before = await readLineup(admin, team.id, week.id);
    await writeLineup(admin, team.id, week.id, {
      origin: "user",
      status: "locked",
      savedAt: new Date().toISOString(),
      slots: [...playerIds, ...benchIds].map((playerId, index) => ({
        playerId,
        starter: index < playerIds.length,
        captain: playerId === pick.captainId,
        vice: playerId === pick.viceId,
        order: index < playerIds.length ? index + 1 : index - playerIds.length + 1,
      })),
    });
    await markLeagueStandingsStale([leagueId]);
    // L'intervento si scrive prima del ricalcolo: se questo non riesce, resta comunque annullabile.
    await record(LEAGUE_ACTIONS.lineup, {
      fantasyTeamId: team.id,
      teamName: team.name,
      matchday: week.number,
      gameweekId: week.id,
      before: before ? { origin: before.origin, status: before.status, savedAt: before.savedAt, slots: before.slots } : null,
      after: lineupSignature(pick),
    });
    return rescoreTeam(admin, team.id, week.id);
  }
  throw httpError("Intervento non riconosciuto.", 400);
}
