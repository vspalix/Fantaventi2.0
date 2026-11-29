// Area superadmin, sezione «Leghe»: tutto quello che qui si legge o si cambia riguarda una sola lega.
// Chi chiama deve aver già controllato che l'utente sia super admin.

import {
  canUndo,
  interventionList,
  LEAGUE_ACTIONS,
  pickCurrentWeek,
  type DirectoryLeague,
  type InterventionDetail,
  type InterventionRow,
  type LeagueAction,
  type LeaguePageData,
  type LeagueState,
  type LeagueTeam,
  type LeagueWeek,
} from "@/lib/admin-leagues";
import { parseLeagueRules } from "@/lib/league-rules";
import { publicHandle } from "@/lib/public-name";
import { loadAdminLeagues } from "@/lib/server/admin-area";
import { writeAdminAudit } from "@/lib/server/audit";
import { getCurrentSeason } from "@/lib/server/catalog";
import { reportIfTechnical } from "@/lib/server/error-report";
import { leagueTeamIds } from "@/lib/server/league-members";
import { fantasyPointsForLeague } from "@/lib/server/league-scores";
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

function stateOf(league: LeagueRecord, delegateIds: string[], teams: { id: string; userId: string }[]): LeagueState {
  return {
    joinCode: String(league.join_code),
    delegateIds,
    memberTeamIds: teams.map((team) => team.id),
    memberUserIds: teams.map((team) => team.userId),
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
    format: rules.format,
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
    interventions: interventionList(history.rows, stateOf(league, delegateIds, teams)),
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
  return {
    scores: teamIds.flatMap((teamId) => {
      const total = points.get(`${teamId}:${gameweekId}`);
      return total === undefined ? [] : [{ fantasyTeamId: teamId, total }];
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
  const inserted = await admin.from("private_league_members").insert({ private_league_id: leagueId, fantasy_team_id: fantasyTeamId });
  if (inserted.error) throw new Error(inserted.error.message);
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
  if (!canUndo(entry, stateOf(current.league, current.delegateIds, current.teams))) {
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
  throw httpError("Intervento non riconosciuto.", 400);
}
