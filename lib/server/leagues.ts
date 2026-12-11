import { cache } from "react";
import { createJoinCode } from "@/lib/join-code";
import { publicHandle } from "@/lib/public-name";
import { CHAMPIONSHIP_STARTED_MESSAGE, awaitsStart, cupWindow, directCupPhases, fitHybridPhases, hasHeadToHead, isDirectCup, moveHybridPhases, newLeagueRange, parseLeagueRules, startedChampionship, type LeagueRange, type LeagueRules } from "@/lib/league-rules";
import { DEFAULT_TEAM_NAME } from "@/lib/team-name";
import { leagueActor } from "@/lib/server/access-policy";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { reportError } from "@/lib/server/error-report";
import { readLeagueSettings } from "@/lib/server/league-settings";
import { changedScoring, nextScoringHistory, scoringLabel } from "@/lib/scoring-history";
import type { LeagueDetail, LeagueSummary, RosterImportSource, ScoringChoice } from "@/lib/types";
import { createDedicatedTeam, ensureProfile, getCurrentSeason, listSeasonTeams, teamInLeague } from "@/lib/server/catalog";
import { writeAdminAuditOrThrow } from "@/lib/server/audit";
import { deleteLeagueData } from "@/lib/server/platform-users";
import { inChunks, readAllChunks, readAllRows } from "@/lib/server/read-all";
import { logFake, realNotificationsAllowed } from "@/lib/outbound";
import { reportError } from "@/lib/server/error-report";
import { sendPushToUsers } from "@/lib/server/web-push";
import { leagueTeamIds } from "@/lib/server/league-members";
import { rosterAppliesFrom } from "@/lib/server/gameweek-cycle";
import { missingSandboxColumn } from "@/lib/server/sandbox-flag";
import { markLeagueStandingsStale } from "@/lib/server/standings-stale";
import { freezeH2hCalendars, lastStartedMatchday } from "@/lib/server/h2h-calendar";
import { assertCupAcceptsTeam, cupWeeks, fitDirectCups, keepCupBrackets } from "@/lib/server/cup-freeze";
import { cupCapacity } from "@/lib/cup";
import { newH2hCalendar } from "@/lib/h2h";

type LeagueRow = {
  id: string;
  name: string;
  join_code: string;
  season_id: string;
  owner_user_id: string;
  start_matchday?: number;
  end_matchday?: number;
};

type FantasyRow = { id: string; name: string; user_id: string };

type JoinedLeague = {
  id: string;
  name: string;
  join_code: string;
  season_id: string;
  owner_user_id: string;
};

function matchday(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

function one<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

async function readLeagueRow(admin: ReturnType<typeof createAdminSupabase>, leagueId: string) {
  const withRange = await admin
    .from("private_leagues")
    .select("id, name, join_code, season_id, owner_user_id, start_matchday, end_matchday")
    .eq("id", leagueId)
    .maybeSingle();

  if (!withRange.error && withRange.data) {
    const row = withRange.data as LeagueRow;
    return {
      row,
      startMatchday: matchday(row.start_matchday, 1),
      endMatchday: matchday(row.end_matchday, 38),
      rangeReady: true,
    };
  }

  if (withRange.error && !/start_matchday|end_matchday/i.test(withRange.error.message)) {
    throw new Error(withRange.error.message);
  }

  const plain = await admin
    .from("private_leagues")
    .select("id, name, join_code, season_id, owner_user_id")
    .eq("id", leagueId)
    .maybeSingle();
  if (plain.error) throw new Error(plain.error.message);
  if (!plain.data) return null;
  return {
    row: plain.data as LeagueRow,
    startMatchday: 1,
    endMatchday: 38,
    rangeReady: false,
  };
}

async function seasonRoundCount(admin: ReturnType<typeof createAdminSupabase>, seasonId: string) {
  const { count, error } = await admin
    .from("gameweeks")
    .select("id", { count: "exact", head: true })
    .eq("season_id", seasonId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

function missingDelegates(message: string) {
  return /league_delegates|schema cache|could not find|relation/i.test(message);
}

async function delegateLeagueIds(admin: ReturnType<typeof createAdminSupabase>, userId: string) {
  const { data, error } = await admin.from("league_delegates").select("league_id").eq("user_id", userId);
  if (error) {
    if (missingDelegates(error.message)) return new Set<string>();
    throw new Error(error.message);
  }
  return new Set((data ?? []).map((row) => row.league_id as string));
}

async function delegateUserIds(admin: ReturnType<typeof createAdminSupabase>, leagueId: string) {
  const { data, error } = await admin.from("league_delegates").select("user_id").eq("league_id", leagueId);
  if (error) {
    if (missingDelegates(error.message)) return [] as string[];
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => row.user_id as string);
}

async function seasonCode(admin: ReturnType<typeof createAdminSupabase>, seasonId: string) {
  const { data } = await admin.from("seasons").select("code").eq("id", seasonId).maybeSingle();
  return (data?.code as string | undefined) ?? "";
}

export const listLeaguesForUser = cache(async (userId: string): Promise<LeagueSummary[]> => {
  const admin = createAdminSupabase();
  const season = await getCurrentSeason(admin);
  const ownedLeagues = async () => {
    const scoped = await admin
      .from("private_leagues")
      .select("id, name, join_code, season_id")
      .eq("owner_user_id", userId)
      .eq("season_id", season.id)
      .eq("is_sandbox", false);
    return scoped.error && missingSandboxColumn(scoped.error.message)
      ? admin.from("private_leagues").select("id, name, join_code, season_id").eq("owner_user_id", userId).eq("season_id", season.id)
      : scoped;
  };
  // Letture indipendenti: partono insieme, ognuna costa un viaggio al database.
  const [teams, ownedResult, delegated] = await Promise.all([
    listSeasonTeams(admin, userId, season.id),
    ownedLeagues(),
    delegateLeagueIds(admin, userId),
  ]);
  const teamById = new Map(teams.map((team) => [team.id, team]));
  if (ownedResult.error) throw new Error(ownedResult.error.message);
  const owned = ownedResult.data;

  const memberships = teams.length === 0
    ? { data: [] as { fantasy_team_id: string; private_leagues: JoinedLeague | JoinedLeague[] | null }[], error: null }
    : await admin
      .from("private_league_members")
      .select("fantasy_team_id, private_leagues(id, name, join_code, season_id, owner_user_id)")
      .in("fantasy_team_id", teams.map((team) => team.id));
  if (memberships.error) throw new Error(memberships.error.message);

  const byId = new Map<string, LeagueSummary>();
  for (const row of memberships.data ?? []) {
    const league = one(row.private_leagues as JoinedLeague | JoinedLeague[] | null);
    if (!league || league.season_id !== season.id) continue;
    const team = teamById.get(row.fantasy_team_id as string);
    const isOwner = league.owner_user_id === userId;
    byId.set(league.id, {
      id: league.id,
      name: league.name,
      joinCode: league.join_code,
      seasonCode: season.code,
      isOwner,
      isManager: isOwner || delegated.has(league.id),
      teamId: team?.id ?? null,
      teamName: team?.name ?? "",
    });
  }
  for (const league of owned ?? []) {
    if (byId.has(league.id as string)) continue;
    byId.set(league.id as string, {
      id: league.id as string,
      name: league.name as string,
      joinCode: league.join_code as string,
      seasonCode: season.code,
      isOwner: true,
      isManager: true,
      teamId: null,
      teamName: "",
    });
  }

  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "it"));
});

/** `carry: false` quando chi chiama scrive subito la rosa (scelta o importata). */
export async function ensureLeagueTeam(userId: string, leagueId: string, preferredName?: string, options?: { carry?: boolean }) {
  const admin = createAdminSupabase();
  const league = await admin.from("private_leagues").select("id, season_id, start_matchday").eq("id", leagueId).maybeSingle();
  if (league.error) throw new Error(league.error.message);
  if (!league.data) throw httpError("Lega non trovata.", 404);
  const seasonId = league.data.season_id as string;
  const name = preferredName?.trim() ?? "";
  const existing = await teamInLeague(admin, userId, leagueId);
  if (existing) {
    if (name && name !== existing.name) {
      const { error } = await admin.from("fantasy_teams").update({ name }).eq("id", existing.id).eq("user_id", userId);
      if (error) throw new Error(error.message);
      return { id: existing.id, name };
    }
    return existing;
  }
  // In una lega con la coppa non si entra a coppa iniziata.
  await assertCupAcceptsTeam(admin, leagueId);

  if (startedChampionship((await readLeagueSettings(admin, leagueId)).rules)) {
    throw httpError(CHAMPIONSHIP_STARTED_MESSAGE, 409);
  }

  const teams = await listSeasonTeams(admin, userId, seasonId);
  const taken = teams.length === 0
    ? { data: [] as { fantasy_team_id: string }[], error: null }
    : await admin.from("private_league_members").select("fantasy_team_id").in("fantasy_team_id", teams.map((team) => team.id));
  if (taken.error) throw new Error(taken.error.message);
  const used = new Set((taken.data ?? []).map((row) => row.fantasy_team_id as string));
  // Chi entra in una lega già iniziata deve entrare «nuovo»: una squadra che ha già formazioni
  // o rosa nelle giornate chiuse di questa lega le porterebbe con sé e salterebbe la media.
  const available = teams.filter((team) => !used.has(team.id));
  const closed = await closedWeeksOf(admin, seasonId, Number(league.data.start_matchday ?? 1));
  let free: (typeof available)[number] | undefined;
  for (const candidate of available) {
    if (await carriesHistory(admin, candidate.id, closed)) continue;
    free = candidate;
    break;
  }
  /** La squadra libera lasciata da parte: resta com'è, la sua rosa si può copiare in quella nuova. */
  const setAside = free ? undefined : available[0];
  const team = free
    ? { id: free.id, name: free.name }
    : {
      id: await createDedicatedTeam(admin, userId, seasonId, name || setAside?.name || DEFAULT_TEAM_NAME),
      name: name || setAside?.name || DEFAULT_TEAM_NAME,
    };
  if (free && name && name !== free.name) {
    const { error } = await admin.from("fantasy_teams").update({ name }).eq("id", free.id).eq("user_id", userId);
    if (error) throw new Error(error.message);
    team.name = name;
  }
  // Chi entra non cambia le sfide già giocate né il tabellone della coppa.
  await freezeH2hCalendars(admin, [leagueId]);
  await keepCupBrackets(admin, [leagueId]);
  const { error } = await admin.from("private_league_members").insert({
    private_league_id: leagueId,
    fantasy_team_id: team.id,
  });
  if (error && error.code !== "23505") throw new Error(error.message);
  await fitDirectCups(admin, [leagueId]);
  if (setAside && options?.carry !== false) await carryRoster(admin, leagueId, seasonId, team.id, setAside.id);
  await markLeagueStandingsStale([leagueId]);
  return team;
}

/** Le giornate di una lega che sono già chiuse per chi entra adesso. */
async function closedWeeksOf(admin: ReturnType<typeof createAdminSupabase>, seasonId: string, startMatchday: number) {
  const next = await rosterAppliesFrom(admin, seasonId);
  if (next <= startMatchday) return { from: startMatchday, ids: [] as string[] };
  const weeks = await admin
    .from("gameweeks")
    .select("id")
    .eq("season_id", seasonId)
    .gte("number", startMatchday)
    .lt("number", next);
  if (weeks.error) throw new Error(weeks.error.message);
  return { from: startMatchday, next, ids: (weeks.data ?? []).map((row) => row.id as string) };
}

async function carriesHistory(
  admin: ReturnType<typeof createAdminSupabase>,
  teamId: string,
  closed: { from: number; next?: number; ids: string[] },
) {
  if (closed.ids.length === 0 || closed.next === undefined) return false;
  const [lineups, stints] = await Promise.all([
    admin.from("lineups").select("id").eq("fantasy_team_id", teamId).in("gameweek_id", closed.ids).limit(1),
    admin.from("roster_stints").select("active_from_gameweek, active_until_gameweek").eq("fantasy_team_id", teamId),
  ]);
  if (lineups.error) throw new Error(lineups.error.message);
  if (stints.error) throw new Error(stints.error.message);
  const next = closed.next;
  return (lineups.data ?? []).length > 0 || (stints.data ?? []).some((row) => (
    Number(row.active_from_gameweek) < next
    && (row.active_until_gameweek === null || Number(row.active_until_gameweek) >= closed.from)
  ));
}

/** Se per entrare è nata una squadra nuova, ci porta la rosa attuale di quella lasciata da parte. */
async function carryRoster(
  admin: ReturnType<typeof createAdminSupabase>,
  leagueId: string,
  seasonId: string,
  teamId: string,
  sourceTeamId: string,
) {
  // Nelle leghe a rose esclusive la rosa si ricompone: potrebbe contenere calciatori già presi.
  if ((await readLeagueSettings(admin, leagueId)).rules.exclusiveRosters) return;
  const playerIds = await openRosterIds(admin, sourceTeamId);
  if (playerIds.length > 0) await copyOpenRoster(admin, teamId, seasonId, playerIds);
}

/** Le giornate tra cui si può scegliere per una lega nuova. */
export async function seasonCalendar(admin: ReturnType<typeof createAdminSupabase>, seasonId: string) {
  const [rounds, open] = await Promise.all([
    seasonRoundCount(admin, seasonId),
    admin
      .from("gameweeks")
      .select("number, deadline_at")
      .eq("season_id", seasonId)
      .in("status", ["scheduled", "open"])
      .gt("deadline_at", new Date().toISOString())
      .order("number", { ascending: true })
      .limit(1),
  ]);
  if (open.error) throw new Error(open.error.message);
  const last = rounds > 0 ? rounds : 38;
  const first = open.data?.[0];
  return {
    rounds,
    last,
    next: first ? Number(first.number) : last,
    nextDeadlineAt: first ? (first.deadline_at as string) : null,
  };
}

export async function createLeague(
  userId: string,
  email: string | undefined,
  name: string,
  rulesInput?: unknown,
  rangeInput?: { startMatchday?: unknown; endMatchday?: unknown },
) {
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 40) {
    throw new Error("Il nome della lega deve avere tra 2 e 40 caratteri.");
  }
  // Una lega nuova non ha giornate passate con regole diverse, né medie da conservare, né un tabellone.
  const parsed = parseLeagueRules(rulesInput);
  const rules = {
    ...parsed,
    scoringHistory: [],
    lateEntryKept: [],
    pointAdjustments: [],
    // Con gli scontri diretti il campionato aspetta il via dell'admin.
    h2h: newH2hCalendar(hasHeadToHead(parsed)),
    cup: { ...parsed.cup, seeds: [], out: {}, gone: {} },
  };

  const admin = createAdminSupabase();
  await ensureProfile(admin, userId, email);
  const season = await getCurrentSeason(admin);
  const id = crypto.randomUUID();
  // La scelta delle giornate si controlla prima di creare qualsiasi cosa.
  const calendar = await seasonCalendar(admin, season.id);
  let chosen: LeagueRange | null = null;
  if (rangeInput?.startMatchday !== undefined) {
    const range = newLeagueRange(rangeInput.startMatchday, rangeInput.endMatchday, calendar.next, calendar.last);
    if (typeof range === "string") throw httpError(range, 400);
    chosen = range;
  }
  if (isDirectCup(rules)) {
    // La fine non si sceglie: è la finale, e segue le squadre iscritte.
    const from = chosen?.from ?? 1;
    assertDirectRoom(rules, from, calendar.last, 1);
    rules.phases = directCupPhases(rules.cup, from, 1, calendar.last);
    chosen = { from, to: rules.phases[0].toMatchday };
  } else if (rules.format === "hybrid") {
    const from = chosen?.from ?? 1;
    const to = chosen?.to ?? calendar.last;
    if (to <= from) throw httpError(CUP_TOO_SHORT, 400);
    rules.phases = fitHybridPhases(rules.phases, from, to);
  }

  let joinCode = createJoinCode();
  let created = false;
  let rulesStored = true;
  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    const withRules = await admin.from("private_leagues").insert({
      id,
      season_id: season.id,
      owner_user_id: userId,
      name: trimmed,
      join_code: joinCode,
      settings: rules,
      competition_format: rules.format,
    });
    let error = withRules.error;
    if (error && /competition_format|schema cache|could not find/i.test(error.message)) {
      error = (await admin.from("private_leagues").insert({
        id,
        season_id: season.id,
        owner_user_id: userId,
        name: trimmed,
        join_code: joinCode,
        settings: rules,
      })).error;
    }
    if (error && /settings/i.test(error.message)) {
      rulesStored = false;
      error = (await admin.from("private_leagues").insert({
        id,
        season_id: season.id,
        owner_user_id: userId,
        name: trimmed,
        join_code: joinCode,
      })).error;
    }
    if (!error) {
      created = true;
      break;
    }
    if (!error.message.toLowerCase().includes("join_code")) throw new Error(error.message);
    joinCode = createJoinCode();
  }
  if (!created) throw new Error("Non sono riuscito a generare un codice invito univoco.");

  const rangePatch: { start_matchday: number; end_matchday?: number } = { start_matchday: chosen?.from ?? 1 };
  const end = chosen?.to ?? calendar.rounds;
  if (end > 0) rangePatch.end_matchday = end;
  const updated = await admin.from("private_leagues").update(rangePatch).eq("id", id);
  const missingColumn = Boolean(updated.error
    && /column|schema cache/i.test(updated.error.message)
    && /start_matchday|end_matchday/i.test(updated.error.message));
  if (updated.error && !missingColumn) {
    throw new Error(
      /38|check constraint/i.test(updated.error.message)
        ? "Il range giornate è ancora limitato a 38. Esegui multi_competition.sql."
        : updated.error.message,
    );
  }

  let squad: { id: string; name: string };
  try {
    squad = await ensureLeagueTeam(userId, id);
  } catch (error) {
    await admin.from("private_leagues").delete().eq("id", id);
    throw error;
  }

  // Serve a proporre il passo giusto: chi ha lasciato un'altra lega può avere già una rosa.
  const needsRoster = await openRosterIds(admin, squad.id).then(
    (ids) => ids.length === 0,
    (error: unknown) => {
      void reportError("Creazione lega: controllo della rosa", error);
      return true;
    },
  );

  return {
    id,
    name: trimmed,
    joinCode,
    seasonCode: season.code,
    needsRoster,
    isOwner: true,
    isManager: true,
    teamId: squad.id,
    teamName: squad.name,
    rules,
    rulesStored,
  };
}

async function openRosterIds(admin: ReturnType<typeof createAdminSupabase>, teamId: string) {
  const rows = await admin
    .from("roster_stints")
    .select("player_id")
    .eq("fantasy_team_id", teamId)
    .is("active_until_gameweek", null);
  if (rows.error) throw new Error(rows.error.message);
  return [...new Set((rows.data ?? []).map((row) => row.player_id as string))];
}

export async function importableRosters(userId: string, exceptLeagueId: string): Promise<RosterImportSource[]> {
  const admin = createAdminSupabase();
  const leagues = await listLeaguesForUser(userId);
  const sources: RosterImportSource[] = [];
  for (const league of leagues) {
    if (league.id === exceptLeagueId || !league.teamId) continue;
    const players = (await openRosterIds(admin, league.teamId)).length;
    if (players === 0) continue;
    sources.push({
      leagueId: league.id,
      leagueName: league.name,
      teamName: league.teamName,
      players,
    });
  }
  return sources;
}

async function leagueByJoinCode(admin: ReturnType<typeof createAdminSupabase>, code: string) {
  const joinCode = code.trim().toUpperCase();
  if (joinCode.length < 4) throw new Error("Inserisci il codice invito.");
  const flagged = await admin
    .from("private_leagues")
    .select("id, name, join_code, season_id, is_sandbox")
    .eq("join_code", joinCode)
    .maybeSingle();
  const plainLeague = flagged.error && missingSandboxColumn(flagged.error.message)
    ? await admin.from("private_leagues").select("id, name, join_code, season_id").eq("join_code", joinCode).maybeSingle()
    : flagged;
  if (plainLeague.error) throw new Error(plainLeague.error.message);
  const league = plainLeague.data as { id: string; name: string; join_code: string; season_id: string; is_sandbox?: boolean } | null;
  if (!league) throw new Error("Nessuna lega trovata con questo codice.");
  if (league.is_sandbox) throw new Error("Questo codice appartiene al laboratorio sandbox e non iscrive a una lega reale.");
  return league;
}

export async function joinRosterOffer(userId: string, input: { code?: string; leagueId?: string }) {
  const admin = createAdminSupabase();
  let leagueId = input.leagueId?.trim() ?? "";
  let name = "";
  if (leagueId) {
    const { rules, ready } = await readLeagueSettings(admin, leagueId);
    if (!ready || rules.visibility !== "public") throw httpError("Questa lega non è pubblica. Serve il codice invito.", 403);
    const row = await admin.from("private_leagues").select("name").eq("id", leagueId).maybeSingle();
    if (row.error) throw new Error(row.error.message);
    if (!row.data) throw httpError("Lega non trovata.", 404);
    name = row.data.name as string;
  } else {
    const league = await leagueByJoinCode(admin, input.code ?? "");
    leagueId = league.id;
    name = league.name;
  }
  if (await teamInLeague(admin, userId, leagueId)) return { needed: false, targetName: name, sources: [] as RosterImportSource[] };
  const sources = await importableRosters(userId, leagueId);
  return { needed: sources.length > 0, targetName: name, sources };
}

async function rosterToImport(admin: ReturnType<typeof createAdminSupabase>, userId: string, targetLeagueId: string, sourceLeagueId: string) {
  if (sourceLeagueId === targetLeagueId) throw httpError("Scegli una rosa di un'altra lega.", 400);
  const source = await teamInLeague(admin, userId, sourceLeagueId);
  if (!source) throw httpError("Questa rosa non è tra le tue.", 403);
  const playerIds = await openRosterIds(admin, source.id);
  if (playerIds.length === 0) throw httpError("Quella rosa non ha calciatori da portare.", 409);
  const settings = await readLeagueSettings(admin, targetLeagueId);
  if (settings.ready && settings.rules.exclusiveRosters) {
    const otherIds = await leagueTeamIds(admin, targetLeagueId);
    if (otherIds.length > 0) {
      const taken = await readAllChunks(otherIds, (ids, from, to) => admin
        .from("roster_stints")
        .select("player_id")
        .in("fantasy_team_id", ids)
        .in("player_id", playerIds)
        .is("active_until_gameweek", null)
        .order("id")
        .range(from, to));
      if (taken.error) throw new Error(taken.error.message);
      if (taken.data.length > 0) {
        throw httpError("In questa lega le rose sono esclusive e alcuni calciatori sono già in un'altra squadra. Puoi entrare con una rosa vuota.", 409);
      }
    }
  }
  return playerIds;
}

async function copyOpenRoster(
  admin: ReturnType<typeof createAdminSupabase>,
  teamId: string,
  seasonId: string,
  playerIds: string[],
) {
  const from = await rosterAppliesFrom(admin, seasonId);
  const inserted = await admin.from("roster_stints").insert(playerIds.map((playerId) => ({
    id: crypto.randomUUID(),
    fantasy_team_id: teamId,
    player_id: playerId,
    active_from_gameweek: from,
    active_until_gameweek: null,
  })));
  if (inserted.error) throw new Error(inserted.error.message);
}

export async function joinLeague(
  userId: string,
  email: string | undefined,
  code: string,
  importFromLeagueId?: string | null,
) {
  const admin = createAdminSupabase();
  await ensureProfile(admin, userId, email);
  const league = await leagueByJoinCode(admin, code);

  let imported: string[] | null = null;
  const already = await teamInLeague(admin, userId, league.id as string);
  if (!already) {
    await assertCanJoin(admin, league.id as string, league.season_id as string);
    if (importFromLeagueId) imported = await rosterToImport(admin, userId, league.id as string, importFromLeagueId);
  }
  const squad = already ?? await ensureLeagueTeam(userId, league.id as string, undefined, { carry: !imported });
  if (imported) {
    await copyOpenRoster(admin, squad.id, league.season_id as string, imported);
    await markLeagueStandingsStale([league.id as string]);
  }

  return {
    id: league.id as string,
    name: league.name as string,
    joinCode: league.join_code as string,
    seasonCode: await seasonCode(admin, league.season_id as string),
    isOwner: false,
    isManager: false,
    teamId: squad.id,
    teamName: squad.name,
  };
}

/**
 * Stagione e giornate di una lega, per far partire subito le letture che ne dipendono.
 * Non controlla i permessi: quelli restano a `getLeagueDetail`, da attendere prima di mostrare qualcosa.
 */
export async function leagueFrame(leagueId: string) {
  const loaded = await readLeagueRow(createAdminSupabase(), leagueId);
  return loaded
    ? { seasonId: loaded.row.season_id as string, startMatchday: loaded.startMatchday, endMatchday: loaded.endMatchday }
    : null;
}

export const getLeagueDetail = cache(async (userId: string, leagueId: string): Promise<LeagueDetail> => {
  const admin = createAdminSupabase();
  const loaded = await readLeagueRow(admin, leagueId);
  if (!loaded) throw httpError("Lega non trovata.", 404);
  const { row: league, startMatchday, endMatchday, rangeReady } = loaded;
  const membersRead = readAllRows((from, to) => admin
    .from("private_league_members")
    .select("fantasy_team_id, fantasy_teams(id, name, user_id)")
    .eq("private_league_id", leagueId)
    .order("fantasy_team_id")
    .range(from, to));
  const delegatesRead = delegateUserIds(admin, leagueId);
  // I nomi partono appena si sanno squadre e delegati, senza aspettare le altre letture.
  const peopleRead = Promise.all([membersRead, delegatesRead]).then(async ([members, delegateIds]) => {
    const teams = members.data.flatMap((row) => {
      const fantasy = one(row.fantasy_teams as FantasyRow | FantasyRow[] | null);
      return fantasy ? [fantasy] : [];
    });
    const userIds = [...new Set([...teams.map((row) => row.user_id), ...delegateIds])];
    const profiles = await readAllChunks(userIds, (ids, from, to) => admin
      .from("profiles")
      .select("id, display_name")
      .in("id", ids)
      .order("id")
      .range(from, to));
    return { teams, profiles };
  });
  const [sandboxFlag, team, roundCount, delegateIds, platformOverride, members, code, settings, people] = await Promise.all([
    admin.from("private_leagues").select("is_sandbox").eq("id", leagueId).maybeSingle(),
    teamInLeague(admin, userId, leagueId, league.season_id as string),
    seasonRoundCount(admin, league.season_id as string),
    delegatesRead,
    isSuperAdmin(userId),
    membersRead,
    seasonCode(admin, league.season_id as string),
    readLeagueSettings(admin, league.id),
    peopleRead,
  ]);
  if (!sandboxFlag.error && (sandboxFlag.data as { is_sandbox?: boolean } | null)?.is_sandbox) {
    throw httpError("Questa lega è il laboratorio sandbox e resta fuori dal gioco.", 404);
  }

  const isOwner = league.owner_user_id === userId;
  const membership = team ? { fantasy_team_id: team.id } : null;

  const actor = leagueActor({
    userId,
    ownerId: String(league.owner_user_id),
    delegateIds,
    isMember: Boolean(membership),
    platformAdmin: platformOverride,
  });
  if (!actor.canEnter) throw httpError("Non fai parte di questa lega.", 403);
  const isManager = actor.isManager;

  if (members.error) throw new Error(members.error.message);
  const { teams } = people;
  const { data: profiles, error: profilesError } = people.profiles;
  if (profilesError) throw new Error(profilesError.message);

  const names = new Map(profiles.map((profile) => [profile.id as string, publicHandle(profile.display_name as string)]));
  const participants = teams.map((row) => {
    const userId = row.user_id;
    const role = userId === league.owner_user_id ? "owner" : delegateIds.includes(userId) ? "admin" : "member";
    return {
      fantasyTeamId: row.id,
      userId,
      teamName: row.name,
      displayName: names.get(userId) ?? "",
      role,
    } as const;
  }).sort((a, b) => a.teamName.localeCompare(b.teamName, "it"));
  const delegates = delegateIds
    .filter((id) => id !== league.owner_user_id)
    .map((id) => ({
      userId: id,
      displayName: names.get(id) || participants.find((participant) => participant.userId === id)?.displayName || "Admin",
    }));

  return {
    id: league.id as string,
    name: league.name as string,
    joinCode: league.join_code as string,
    seasonCode: code,
    isOwner,
    isManager,
    platformOverride,
    teamId: team?.id ?? null,
    teamName: team?.name ?? "",
    isMember: Boolean(membership),
    delegates,
    participants,
    startMatchday,
    endMatchday,
    rangeReady,
    seasonId: league.season_id,
    roundCount,
    rules: settings.rules,
  };
});

async function assertCanJoin(
  admin: ReturnType<typeof createAdminSupabase>,
  leagueId: string,
  seasonId: string,
) {
  const { rules, ready, range } = await readLeagueSettings(admin, leagueId);
  if (ready && startedChampionship(rules)) throw httpError(CHAMPIONSHIP_STARTED_MESSAGE, 409);
  if (!ready || rules.enrollment !== "closed") return;
  const { count, error } = await admin
    .from("private_league_members")
    .select("fantasy_team_id", { count: "exact", head: true })
    .eq("private_league_id", leagueId);
  if (error) throw new Error(error.message);
  if ((count ?? 0) >= (rules.maxMembers ?? 0)) {
    throw httpError("La lega ha tutti gli slot occupati.", 409);
  }
  const { data: weeks, error: weekError } = await admin
    .from("gameweeks")
    .select("number, status, deadline_at")
    .eq("season_id", seasonId);
  if (weekError) throw new Error(weekError.message);
  // Conta l'inizio della lega, non quello del campionato: le giornate precedenti non la riguardano.
  const started = (weeks ?? []).some((week) => Number(week.number) >= range.from && (
    week.status === "locked"
    || week.status === "scored"
    || week.status === "final"
    || new Date(week.deadline_at as string).getTime() <= Date.now()
  ));
  if (started) throw httpError("Questa lega è a numero chiuso ed è già iniziata: non accetta nuovi ingressi.", 409);
}

/** Quante leghe pubbliche si mostrano per volta. */
export const PUBLIC_LEAGUES_PAGE = 20;

/**
 * Le leghe pubbliche a cui non si è iscritti, una pagina alla volta e cercabili per nome.
 * `own`: le leghe dell'utente, se chi chiama le sta già leggendo (evita di calcolarle due volte).
 */
export async function listPublicLeagues(
  userId: string,
  own?: Promise<LeagueSummary[]>,
  options: { search?: string; offset?: number } = {},
): Promise<{ leagues: LeagueSummary[]; next: number | null }> {
  const admin = createAdminSupabase();
  const season = await getCurrentSeason(admin);
  const offset = Math.max(0, Math.trunc(options.offset ?? 0) || 0);
  // I caratteri speciali di `like` cercati per quello che sono.
  const search = (options.search ?? "").trim().slice(0, 40).replace(/[\\%_*]/g, "\\$&");
  let query = admin
    .from("private_leagues")
    .select("id, name, join_code, settings")
    .eq("season_id", season.id)
    .eq("settings->>visibility", "public");
  if (search) query = query.ilike("name", `%${search}%`);
  const [found, joined] = await Promise.all([
    // Una riga in più dice se c'è un'altra pagina.
    query.order("name").order("id").range(offset, offset + PUBLIC_LEAGUES_PAGE),
    own ?? listLeaguesForUser(userId),
  ]);
  if (found.error) {
    if (/settings/i.test(found.error.message)) return { leagues: [], next: null };
    throw new Error(found.error.message);
  }
  const mine = new Set(joined.map((league) => league.id));
  const rows = found.data ?? [];
  return {
    next: rows.length > PUBLIC_LEAGUES_PAGE ? offset + PUBLIC_LEAGUES_PAGE : null,
    leagues: rows.slice(0, PUBLIC_LEAGUES_PAGE).flatMap((row) => {
      const rules = parseLeagueRules(row.settings);
      if (rules.visibility !== "public" || startedChampionship(rules) || mine.has(row.id as string)) return [];
      return [{
        id: row.id as string,
        name: row.name as string,
        joinCode: row.join_code as string,
        seasonCode: season.code,
        isOwner: false,
        isManager: false,
        teamId: null,
        teamName: "",
      }];
    }),
  };
}

export async function joinPublicLeague(
  userId: string,
  email: string | undefined,
  leagueId: string,
  importFromLeagueId?: string | null,
) {
  const admin = createAdminSupabase();
  await ensureProfile(admin, userId, email);
  const season = await getCurrentSeason(admin);
  const { rules, ready } = await readLeagueSettings(admin, leagueId);
  if (!ready || rules.visibility !== "public") {
    throw httpError("Questa lega non è pubblica. Serve il codice invito.", 403);
  }
  let imported: string[] | null = null;
  const already = await teamInLeague(admin, userId, leagueId);
  if (!already) {
    await assertCanJoin(admin, leagueId, season.id);
    if (importFromLeagueId) imported = await rosterToImport(admin, userId, leagueId, importFromLeagueId);
  }
  const { data: league, error } = await admin
    .from("private_leagues")
    .select("id, name, join_code")
    .eq("id", leagueId)
    .eq("season_id", season.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!league) throw httpError("Lega non trovata.", 404);
  const squad = already ?? await ensureLeagueTeam(userId, leagueId, undefined, { carry: !imported });
  if (imported) {
    await copyOpenRoster(admin, squad.id, season.id, imported);
    await markLeagueStandingsStale([leagueId]);
  }
  return {
    id: league.id as string,
    name: league.name as string,
    joinCode: league.join_code as string,
    seasonCode: season.code,
    isOwner: false,
    isManager: false,
    teamId: squad.id,
    teamName: squad.name,
  };
}

/** La prima giornata che non è ancora cominciata. A calendario finito, quella dopo l'ultima. */
async function firstOpenMatchday(admin: ReturnType<typeof createAdminSupabase>, seasonId: string) {
  const open = await admin
    .from("gameweeks")
    .select("number")
    .eq("season_id", seasonId)
    .in("status", ["scheduled", "open"])
    .gt("deadline_at", new Date().toISOString())
    .order("number", { ascending: true })
    .limit(1);
  if (open.error) throw new Error(open.error.message);
  if (open.data?.[0]) return Number(open.data[0].number);
  const rounds = await seasonRoundCount(admin, seasonId);
  return (rounds > 0 ? rounds : 38) + 1;
}

const CUP_TOO_SHORT = "Per la coppa servono almeno due giornate: una di regular season e una di coppa.";

/** Un'eliminazione diretta deve poter far giocare tutte entro la fine del campionato. */
function assertDirectRoom(rules: LeagueRules, from: number, last: number, members: number) {
  const room = cupCapacity(last - from + 1);
  const asked = Math.max(members, rules.enrollment === "closed" ? rules.maxMembers ?? 0 : 0, 2);
  if (asked > room) {
    throw httpError(`Dalla giornata ${from} il campionato ha posto per ${room} squadre al massimo: scegli di partire prima o riduci i posti.`, 400);
  }
}

/**
 * Una lega «A fasi»: la coppa finisce con la lega, parte da una giornata non ancora cominciata
 * e, una volta cominciata, non si cambia più. Sistema le fasi di `rules`.
 * Restituisce l'ultima giornata quando la decide il tabellone (eliminazione diretta).
 */
async function checkCupChange(
  admin: ReturnType<typeof createAdminSupabase>,
  league: { seasonId: string; startMatchday: number; endMatchday: number; roundCount: number; participants: unknown[] },
  current: LeagueRules,
  rules: LeagueRules,
  range: LeagueRange,
) {
  const direct = isDirectCup(rules);
  const last = league.roundCount > 0 ? league.roundCount : 38;
  if (direct) {
    assertDirectRoom(rules, range.from, last, league.participants.length);
    rules.phases = directCupPhases(rules.cup, range.from, league.participants.length, last);
  } else if (rules.format === "hybrid") {
    if (range.to <= range.from) throw httpError(CUP_TOO_SHORT, 400);
    rules.phases = fitHybridPhases(rules.phases, range.from, range.to);
  }
  const end = direct ? rules.phases[0].toMatchday : null;
  const shape = (value: LeagueRules, from: number, to: number) => {
    if (value.format !== "hybrid") return "";
    // Nell'eliminazione diretta contano partenza e durata dei turni: la fine segue da sé.
    return isDirectCup(value)
      ? JSON.stringify(["diretta", from, value.cup.length])
      : JSON.stringify([fitHybridPhases(value.phases, from, to), value.cup.qualifiers, value.cup.length]);
  };
  if (shape(current, league.startMatchday, league.endMatchday) === shape(rules, range.from, range.to)) {
    // Il tabellone già fissato resta con le sue giornate.
    if (direct && current.cup.seeds.length > 0) {
      rules.phases = current.phases;
      return league.endMatchday;
    }
    if (!direct && rules.format === "hybrid") rules.phases = fitHybridPhases(current.phases, range.from, range.to);
    return end;
  }
  const weeks = await cupWeeks(admin, { id: "", seasonId: league.seasonId, startMatchday: 1, endMatchday: 1000 });
  const now = Date.now();
  const old = cupWindow(current, { from: league.startMatchday, to: league.endMatchday });
  // Con una squadra sola la coppa non è partita davvero: la si può ancora spostare.
  const playing = old && lastStartedMatchday(weeks, league.startMatchday, now) >= old.from && league.participants.length >= 2;
  if (old && (current.cup.seeds.length > 0 || (playing && !awaitsStart(current)))) {
    throw httpError("La coppa è già iniziata: formato, giornate e tabellone non si cambiano più.", 409);
  }
  const next = cupWindow(rules, range);
  const started = lastStartedMatchday(weeks, range.from, now);
  if (next && next.from <= started) {
    throw httpError(`La coppa deve partire da una giornata non ancora cominciata: la prima possibile è la ${started + 1}.`, 400);
  }
  return end;
}

export async function updateLeague(
  userId: string,
  leagueId: string,
  input: {
    name?: string;
    regenerateCode?: boolean;
    startMatchday?: number;
    endMatchday?: number;
    rules?: Partial<LeagueRules>;
    /** Se cambia un bonus a lega iniziata: vale da ora o per tutte le giornate. */
    scoringApply?: unknown;
    grantDelegateUserId?: string;
    revokeDelegateUserId?: string;
  },
) {
  const detail = await getLeagueDetail(userId, leagueId);
  if (!detail.isManager) throw httpError("Solo l'admin della lega può modificarla.", 403);

  const admin = createAdminSupabase();
  const patch: { name?: string; join_code?: string; start_matchday?: number; end_matchday?: number } = {};
  if (typeof input.name === "string") {
    const trimmed = input.name.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      throw new Error("Il nome della lega deve avere tra 2 e 40 caratteri.");
    }
    patch.name = trimmed;
  }
  if (input.regenerateCode) patch.join_code = createJoinCode();

  const hasRange = input.startMatchday !== undefined || input.endMatchday !== undefined;
  if (hasRange) {
    if (!detail.rangeReady) {
      throw new Error("Per salvare il range giornate esegui league_hub.sql nell'editor SQL di Supabase.");
    }
    const start = input.startMatchday ?? detail.startMatchday;
    const end = input.endMatchday ?? detail.endMatchday;
    const rounds = detail.roundCount;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || start > end || (rounds > 0 && end > rounds)) {
      throw new Error(
        rounds > 0
          ? `Il range deve stare tra la giornata 1 e la ${rounds}, con inizio non successivo alla fine.`
          : "Il range deve partire dalla giornata 1, con inizio non successivo alla fine.",
      );
    }
    patch.start_matchday = start;
    patch.end_matchday = end;
  }

  // A coppa iniziata il tabellone si fissa con le regole di prima, non con quelle nuove.
  if (input.rules || hasRange) await keepCupBrackets(admin, [leagueId]);
  const current = (await readLeagueSettings(admin, leagueId)).rules;
  if (startedChampionship(current) && patch.start_matchday !== undefined && patch.start_matchday !== detail.startMatchday) {
    throw httpError("Il campionato è avviato: la giornata di inizio non si può più cambiare.", 409);
  }
  // Cambiando solo le giornate di una lega a fasi si adatta anche il periodo della coppa.
  const changes: Partial<LeagueRules> | undefined = input.rules ?? (hasRange && current.format === "hybrid" ? {
    phases: moveHybridPhases(current.phases, patch.start_matchday ?? detail.startMatchday, patch.end_matchday ?? detail.endMatchday),
  } : undefined);
  const rules = changes ? parseLeagueRules({
    ...current,
    ...changes,
    bonusMalus: { ...current.bonusMalus, ...changes.bonusMalus },
    bonusEnabled: { ...current.bonusEnabled, ...changes.bonusEnabled },
    phases: changes.phases ?? current.phases,
    checkpoints: changes.checkpoints ?? current.checkpoints,
    cup: { ...current.cup, ...changes.cup },
  }, changes.format ?? current.format) : null;
  if (rules) {
    // Storico dei bonus, medie conservate e correzioni li scrive solo il server: quelli della richiesta non contano.
    rules.scoringHistory = current.scoringHistory;
    rules.lateEntryKept = current.lateEntryKept;
    rules.pointAdjustments = current.pointAdjustments;
    rules.h2h = current.h2h;
    const duel = hasHeadToHead(rules);
    if (startedChampionship(current)) {
      if (rules.format !== current.format || !duel) {
        throw httpError("Il campionato è avviato: il formato non si può più cambiare.", 409);
      }
    } else if (!duel) {
      rules.h2h = { ...current.h2h, needsStart: false, started: null };
    } else if (!hasHeadToHead(current)) {
      // Passando agli scontri prima che si giochi, il campionato aspetta il via dell'admin.
      const waits = await firstOpenMatchday(admin, detail.seasonId) <= (patch.start_matchday ?? detail.startMatchday);
      rules.h2h = { ...current.h2h, needsStart: waits, started: null };
    }
    rules.cup = { ...rules.cup, seeds: current.cup.seeds, out: current.cup.out, gone: current.cup.gone };
    const end = await checkCupChange(admin, detail, current, rules, {
      from: patch.start_matchday ?? detail.startMatchday,
      to: patch.end_matchday ?? detail.endMatchday,
    });
    // Nell'eliminazione diretta l'ultima giornata la decide il tabellone.
    if (end !== null && detail.rangeReady) {
      patch.start_matchday = patch.start_matchday ?? detail.startMatchday;
      patch.end_matchday = end;
    }
    if (rules.enrollment === "closed" && detail.participants.length > (rules.maxMembers ?? 0)) {
      throw httpError(`Nella lega ci sono già ${detail.participants.length} squadre: i posti non possono essere di meno.`, 409);
    }
    const start = patch.start_matchday ?? detail.startMatchday;
    const closing = current.enrollment !== "closed" && rules.enrollment === "closed";
    const changed = changedScoring(current, rules);
    const from = closing || changed.length > 0 ? await firstOpenMatchday(admin, detail.seasonId) : start;
    // Chiudendo le iscrizioni a lega iniziata, chi è già dentro conserva la media di ingresso.
    if (closing && from > start) {
      rules.lateEntryKept = [...new Set([...current.lateEntryKept, ...detail.participants.map((team) => team.fantasyTeamId)])];
    }
    if (changed.length > 0) {
      const apply = input.scoringApply === "from-now" || input.scoringApply === "all" ? input.scoringApply : null;
      // Senza giornate già iniziate non c'è niente da scegliere.
      if (from > start && !apply) {
        const choice: ScoringChoice = { fromMatchday: from, changed: changed.map(scoringLabel) };
        throw Object.assign(httpError("Scegli se la modifica vale da ora o per tutte le giornate.", 409), { scoringChoice: choice });
      }
      rules.scoringHistory = nextScoringHistory(current, rules, from > start ? apply ?? "all" : "all", from);
    }
  }
  if (input.grantDelegateUserId || input.revokeDelegateUserId) {
    if (!detail.isOwner && !detail.platformOverride) throw httpError("Solo chi ha creato la lega può nominare un admin.", 403);
    if (input.grantDelegateUserId) {
      if (input.grantDelegateUserId === userId) throw httpError("Sei già l'admin della lega.", 409);
      if (!detail.participants.some((participant) => participant.userId === input.grantDelegateUserId)) {
        throw httpError("Puoi nominare solo un partecipante della lega.", 409);
      }
      const granted = await admin.from("league_delegates").upsert({
        league_id: leagueId,
        user_id: input.grantDelegateUserId,
        granted_by: userId,
      }, { onConflict: "league_id,user_id" });
      if (granted.error) {
        if (missingDelegates(granted.error.message)) {
          throw httpError("Per gli admin delegati esegui league_roles.sql nell'editor SQL di Supabase.", 409);
        }
        throw new Error(granted.error.message);
      }
    }
    if (input.revokeDelegateUserId) {
      const revoked = await admin.from("league_delegates").delete().eq("league_id", leagueId).eq("user_id", input.revokeDelegateUserId);
      if (revoked.error) {
        if (missingDelegates(revoked.error.message)) {
          throw httpError("Per gli admin delegati esegui league_roles.sql nell'editor SQL di Supabase.", 409);
        }
        throw new Error(revoked.error.message);
      }
    }
  }

  if (!patch.name && !patch.join_code && !hasRange && !rules) return getLeagueDetail(userId, leagueId);

  const saved = rules
    ? await admin.from("private_leagues").update({ ...patch, settings: rules, competition_format: rules.format }).eq("id", leagueId)
    : await admin.from("private_leagues").update(patch).eq("id", leagueId);
  let error = saved.error;
  if (error && rules && /competition_format|schema cache|could not find/i.test(error.message)) {
    error = (await admin.from("private_leagues").update({ ...patch, settings: rules }).eq("id", leagueId)).error;
  }
  if (error) throw new Error(error.message);
  if (rules || hasRange) await markLeagueStandingsStale([leagueId]);
  if (rules) await fitDirectCups(admin, [leagueId]);
  return getLeagueDetail(userId, leagueId);
}

export async function removeParticipant(userId: string, leagueId: string, fantasyTeamId: string) {
  const detail = await getLeagueDetail(userId, leagueId);
  if (!detail.isManager) throw httpError("Solo l'admin della lega può rimuovere un partecipante.", 403);

  const admin = createAdminSupabase();
  await freezeH2hCalendars(admin, [leagueId]);
  await keepCupBrackets(admin, [leagueId], { leaving: [fantasyTeamId] });
  const { error } = await admin
    .from("private_league_members")
    .delete()
    .eq("private_league_id", leagueId)
    .eq("fantasy_team_id", fantasyTeamId);
  if (error) throw new Error(error.message);
  await fitDirectCups(admin, [leagueId]);
  await markLeagueStandingsStale([leagueId]);
  return getLeagueDetail(userId, leagueId);
}

/** Passa il ruolo di presidente a un altro partecipante. Chi cedeva resta nella lega come partecipante. */
export async function transferOwnership(userId: string, leagueId: string, newOwnerUserId: string) {
  const detail = await getLeagueDetail(userId, leagueId);
  if (!detail.isOwner && !detail.platformOverride) throw httpError("Solo il presidente della lega può trasferire il ruolo.", 403);
  if (newOwnerUserId === userId && detail.isOwner) throw httpError("Sei già il presidente della lega.", 409);
  if (!detail.participants.some((participant) => participant.userId === newOwnerUserId)) {
    throw httpError("Puoi scegliere solo un partecipante della lega.", 409);
  }
  const admin = createAdminSupabase();
  const moved = await admin.from("private_leagues").update({ owner_user_id: newOwnerUserId }).eq("id", leagueId);
  if (moved.error) throw new Error(moved.error.message);
  // Il nuovo presidente non ha bisogno del ruolo di admin delegato.
  const cleared = await admin.from("league_delegates").delete().eq("league_id", leagueId).eq("user_id", newOwnerUserId);
  if (cleared.error && !missingDelegates(cleared.error.message)) throw new Error(cleared.error.message);
}

/** Tabelle con i dati della lega e la colonna che le lega a essa: tutto ciò che lo scioglimento cancella. */
const LEAGUE_DATA_TABLES: { table: string; column: string }[] = [
  { table: "private_league_members", column: "private_league_id" },
  { table: "league_delegates", column: "league_id" },
  { table: "league_regulations", column: "league_id" },
  { table: "league_feed", column: "league_id" },
  { table: "league_badges", column: "league_id" },
  { table: "live_rank_snapshots", column: "league_id" },
  { table: "league_standings", column: "private_league_id" },
  { table: "league_week_scores", column: "private_league_id" },
  { table: "league_standings_state", column: "private_league_id" },
];

/** Copia di tutti i dati della lega, letta prima di cancellarla. Una tabella che non esiste ancora conta come vuota. */
async function snapshotLeague(admin: ReturnType<typeof createAdminSupabase>, league: Record<string, unknown>) {
  const leagueId = league.id as string;
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const { table, column } of LEAGUE_DATA_TABLES) {
    const read = await readAllRows<Record<string, unknown>>((from, to) => admin.from(table).select("*").eq(column, leagueId).range(from, to));
    if (read.error) {
      if (/schema cache|could not find|does not exist/i.test(read.error.message)) continue;
      throw new Error(read.error.message);
    }
    data[table] = read.data;
  }
  const teamIds = (data.private_league_members ?? []).map((row) => row.fantasy_team_id as string);
  const teams = await readAllChunks<Record<string, unknown>>(teamIds, (chunk, from, to) => admin.from("fantasy_teams").select("id, user_id, name, season_id").in("id", chunk).order("id").range(from, to));
  if (teams.error) throw new Error(teams.error.message);
  return { league, ...data, fantasy_teams: teams.data };
}

/**
 * Scioglie la lega: spariscono lega, partecipazioni, regolamento e bacheca. Le squadre restano ai giocatori.
 * Serve il nome esatto della lega. Prima di cancellare, tutti i suoi dati finiscono nel registro delle azioni:
 * se il registro non si scrive, la lega non viene toccata.
 */
export async function dissolveLeague(userId: string, leagueId: string, confirmName: string) {
  const detail = await getLeagueDetail(userId, leagueId);
  if (!detail.isOwner && !detail.platformOverride) throw httpError("Solo il presidente della lega può scioglierla.", 403);
  const admin = createAdminSupabase();
  const found = await admin.from("private_leagues").select("*").eq("id", leagueId).maybeSingle();
  if (found.error) throw new Error(found.error.message);
  if (!found.data) throw httpError("Lega non trovata.", 404);
  if (typeof confirmName !== "string" || confirmName !== found.data.name) {
    throw httpError("Per sciogliere la lega scrivi il suo nome esatto.", 409);
  }
  const snapshot = await snapshotLeague(admin, found.data as Record<string, unknown>);
  await writeAdminAuditOrThrow(userId, {
    action: "league.dissolve",
    targetType: "league",
    targetId: leagueId,
    detail: { name: found.data.name, snapshot },
  });
  const people = [...new Set(detail.participants.map((participant) => participant.userId).filter((id): id is string => Boolean(id)))];
  await deleteLeagueData(admin, leagueId);
  await notifyDissolved(admin, people, String(found.data.name));
}

/** Avviso a tutti i partecipanti: nell'app e sul telefono. La lega è già sciolta, quindi un errore qui non la riporta indietro. */
async function notifyDissolved(admin: ReturnType<typeof createAdminSupabase>, userIds: string[], leagueName: string) {
  if (userIds.length === 0) return;
  const title = "Lega sciolta";
  const body = `La lega «${leagueName}» è stata sciolta dal presidente. Le tue squadre restano nel tuo account.`;
  if (!realNotificationsAllowed()) {
    logFake("Avviso di lega sciolta", `non inviato a ${userIds.length} persone. ${title} | ${body}`);
    return;
  }
  try {
    for (const part of inChunks(userIds, 500)) {
      const saved = await admin.from("user_notices").insert(part.map((id) => ({ user_id: id, title, body })));
      if (saved.error) throw new Error(saved.error.message);
    }
  } catch (error) {
    void reportError("Avviso nell'app: lega sciolta", error);
  }
  try {
    await sendPushToUsers(userIds, { title, body, url: "/leghe" }, admin);
  } catch (error) {
    void reportError("Notifica sul telefono: lega sciolta", error);
  }
}
