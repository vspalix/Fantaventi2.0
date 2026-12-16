import { PLAYING_DAYS, summarizePeople, TEST_EMAIL_SUFFIX, type DashboardAccount, type PeopleSummary } from "@/lib/admin-dashboard";
import { gamePeople, type GamePeople, type Joined } from "@/lib/admin-games";
import { loadAdminLeagues } from "@/lib/server/admin-area";
import { reportIfTechnical } from "@/lib/server/error-report";
import { listTournaments } from "@/lib/server/player-survivor/store";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { listTournamentRows } from "@/lib/server/survivor/store";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Competition } from "@/lib/survivor/competition";

// Persone della Dashboard, in tutto e per gioco: solo letture, nessuna scrittura nel database.

export type PeopleData = {
  people: PeopleSummary;
  /** null per un gioco = la lettura non è riuscita. */
  games: (GamePeople | { game: GamePeople["game"]; joined: null })[];
};

const DAY = 24 * 60 * 60 * 1000;

type Ids = { joined: Joined[]; active: string[]; /** Quando è stato aperto il gioco in corso, se si sa. */ openedAt?: number | null };

const earliest = (dates: string[]) => (dates.length > 0 ? Math.min(...dates.map((date) => Date.parse(date))) : null);

/** L'elenco degli account sta nel sistema di accesso di Supabase, a pagine. */
async function readAccounts(): Promise<DashboardAccount[]> {
  const admin = createAdminSupabase();
  const accounts: DashboardAccount[] = [];
  const perPage = 1000;
  // Tutte le pagine; il limite è solo un fermo di sicurezza (200.000 account).
  for (let page = 1; page <= 200; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage });
    if (listed.error) throw new Error(listed.error.message);
    for (const user of listed.data.users) accounts.push({ id: user.id, email: user.email ?? "", createdAt: user.created_at });
    if (listed.data.users.length === 0 || !listed.data.nextPage) break;
  }
  return accounts;
}

function rowsOrThrow<T>(result: { data: T[]; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/** FantaVenti: chi ha una squadra in una lega vera; attivo chi ha salvato una formazione di recente. */
async function fantaIds(since: string): Promise<Ids> {
  const admin = createAdminSupabase();
  // Tutto insieme: le iscrizioni si leggono intere e si filtrano dopo, senza aspettare l'elenco delle leghe.
  const [{ leagues }, teams, saved, memberships] = await Promise.all([
    loadAdminLeagues(),
    readAllRows((from, to) => admin.from("fantasy_teams").select("id, user_id, created_at").order("id").range(from, to)).then(rowsOrThrow),
    readAllRows((from, to) => admin.from("lineups").select("fantasy_team_id").eq("origin", "user").gte("saved_at", since).order("id").range(from, to)).then(rowsOrThrow),
    readAllRows((from, to) => admin.from("private_league_members").select("private_league_id, fantasy_team_id")
      .order("private_league_id").order("fantasy_team_id").range(from, to)).then(rowsOrThrow),
  ]);
  const real = new Set(leagues.filter((league) => !league.sandbox).map((league) => league.id));
  const members = memberships.filter((row) => real.has(row.private_league_id as string));
  const owner = new Map(teams.map((row) => [row.id as string, row.user_id as string]));
  const owners = (rows: { fantasy_team_id: unknown }[]) => rows.flatMap((row) => owner.get(row.fantasy_team_id as string) ?? []);
  const created = new Map(teams.map((row) => [row.id as string, row.created_at as string]));
  const joined = members.flatMap((row) => {
    const user = owner.get(row.fantasy_team_id as string);
    return user ? [{ user, at: created.get(row.fantasy_team_id as string)! }] : [];
  });
  return { joined, active: owners(saved) };
}

/** Survivor e Last Man Standing: iscritti ai tornei veri aperti; attivo chi ha scelto una squadra di recente. */
async function survivorIds(competition: Competition, since: string): Promise<Ids> {
  const admin = createAdminSupabase();
  const rows = (await listTournamentRows(competition)).filter((row) => !row.is_test && row.status === "open");
  const open = rows.map((row) => row.id);
  const players = rowsOrThrow(await readAllChunks<{ id: string; user_id: string | null; entered_at: string }>(open, (ids, from, to) => admin
    .from("survivor_players").select("id, user_id, entered_at").in("tournament_id", ids).order("id").range(from, to)));
  const paths = rowsOrThrow(await readAllChunks<{ id: string; player_id: string }>(players.map((player) => player.id), (ids, from, to) => admin
    .from("survivor_paths").select("id, player_id").in("player_id", ids).order("id").range(from, to)));
  const picks = rowsOrThrow(await readAllChunks<{ path_id: string }>(paths.map((path) => path.id), (ids, from, to) => admin
    .from("survivor_picks").select("path_id").in("path_id", ids).gte("saved_at", since).order("id").range(from, to)));
  const user = new Map(players.map((player) => [player.id, player.user_id]));
  const playerOf = new Map(paths.map((path) => [path.id, path.player_id]));
  return {
    joined: players.flatMap((player) => (player.user_id ? [{ user: player.user_id, at: player.entered_at }] : [])),
    active: picks.flatMap((pick) => user.get(playerOf.get(pick.path_id) ?? "") ?? []),
    openedAt: earliest(rows.map((row) => row.created_at)),
  };
}

async function playerSurvivorIds(since: string): Promise<Ids> {
  const admin = createAdminSupabase();
  const rows = (await listTournaments()).filter((row) => !row.is_test && row.status === "open");
  const open = rows.map((row) => row.id);
  const entries = rowsOrThrow(await readAllChunks<{ id: string; user_id: string; created_at: string }>(open, (ids, from, to) => admin
    .from("ps_entries").select("id, user_id, created_at").in("tournament_id", ids).order("id").range(from, to)));
  const picks = rowsOrThrow(await readAllChunks<{ entry_id: string }>(entries.map((entry) => entry.id), (ids, from, to) => admin
    .from("ps_picks").select("entry_id").in("entry_id", ids).gte("saved_at", since).order("id").range(from, to)));
  const user = new Map(entries.map((entry) => [entry.id, entry.user_id]));
  return { joined: entries.map((entry) => ({ user: entry.user_id, at: entry.created_at })), active: picks.flatMap((pick) => user.get(pick.entry_id) ?? []), openedAt: earliest(rows.map((row) => row.created_at)) };
}

export async function loadPeople(): Promise<PeopleData> {
  const admin = createAdminSupabase();
  const now = Date.now();
  const since = new Date(now - PLAYING_DAYS * DAY).toISOString();
  const attempt = (where: string, read: Promise<Ids>): Promise<Ids | null> => read.catch((error: unknown) => {
    reportIfTechnical(where, error);
    return null;
  });
  const [accounts, web, app, fanta, survivor, lms, players] = await Promise.all([
    readAccounts(),
    readAllRows((from, to) => admin.from("push_subscriptions").select("user_id").order("endpoint").range(from, to)).then(rowsOrThrow),
    readAllRows((from, to) => admin.from("device_push_tokens").select("user_id").order("token").range(from, to)).then(rowsOrThrow),
    attempt("Admin: persone di FantaVenti", fantaIds(since)),
    attempt("Admin: persone di Survivor", survivorIds("serie-a", since)),
    attempt("Admin: persone di Last Man Standing", survivorIds("premier", since)),
    attempt("Admin: persone di Player Survivor", playerSurvivorIds(since)),
  ]);
  const read = [fanta, survivor, lms, players];
  const people = summarizePeople(
    accounts,
    read.flatMap((ids) => ids?.active ?? []),
    [...web, ...app].map((row) => row.user_id as string),
    read.flatMap((ids) => ids?.joined.map((item) => item.user) ?? []),
    now,
  );
  const real = new Set(accounts.filter((account) => !account.email.toLowerCase().endsWith(TEST_EMAIL_SUFFIX)).map((account) => account.id));
  const games = (["fantaventi", "survivor", "lms", "player-survivor"] as const).map((game, index) => {
    const ids = read[index];
    return ids ? gamePeople(game, ids.joined, ids.active, real, now, ids.openedAt ?? null) : { game, joined: null };
  });
  return { people, games };
}
