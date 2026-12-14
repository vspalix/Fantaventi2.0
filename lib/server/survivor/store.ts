// Survivor e Last Man Standing: letture. Di FantaVenti si leggono soltanto profili, club, giornate e partite.
import { PREMIER_COMPETITION_ID } from "@/lib/premier/clubs";
import { premierRows } from "@/lib/server/premier";
import { PROVISIONAL_SOURCE, readScores } from "@/lib/server/provisional-votes";
import { inParallel, readAllChunks, readAllRows } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { NO_DEADLINE, type Club, type Snapshot, type Tournament, type Turn, type TurnMatch } from "@/lib/survivor/engine";
import { movedKickoffs, type PickOutcome } from "@/lib/survivor/rules";
import { competitionOf, type Competition } from "@/lib/survivor/competition";

export const DB_NOT_READY = "Il database di Survivor non è ancora pronto.";

export function fail(message: string, status = 409) {
  return Object.assign(new Error(message), { status });
}

export function missingTables(message: string) {
  return /survivor_|premier_/i.test(message) && /could not find|schema cache|does not exist/i.test(message);
}

/** Il risultato di una richiesta al database, o l'errore giusto. */
export function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (!result.error) return result.data;
  if (missingTables(result.error.message)) throw fail(DB_NOT_READY);
  throw new Error(result.error.message);
}

export type TournamentRow = {
  id: string;
  season_id: string;
  competition?: string | null;
  premier_season?: string | null;
  name: string;
  start_matchday: number | null;
  status: Tournament["status"];
  prize_text: string;
  is_test: boolean;
  result: Tournament["result"];
  created_at: string;
};

export function tournamentOf(row: TournamentRow): Tournament {
  return {
    id: row.id,
    seasonId: row.season_id,
    competition: competitionOf(row.competition),
    premierSeason: row.premier_season ?? null,
    name: row.name,
    startMatchday: row.start_matchday,
    status: row.status,
    prizeText: row.prize_text,
    isTest: row.is_test,
    result: row.result ?? null,
  };
}

/** Senza campionato tornano tutti. Il filtro sta qui, così vale anche prima della colonna nel database. */
export async function listTournamentRows(competition?: Competition) {
  const db = createAdminSupabase();
  const rows = must(await db.from("survivor_tournaments").select("*").order("created_at", { ascending: false })) as TournamentRow[];
  return competition ? rows.filter((row) => competitionOf(row.competition) === competition) : rows;
}

type ClubRow = { club_id: string; clubs: { code: string; club_translations: { locale: string; name: string; short_name: string }[] | null } | null };

async function clubRows(seasonId: string, competition: Competition): Promise<ClubRow[]> {
  const db = createAdminSupabase();
  if (competition === "premier") {
    const rows = must(await db.from("clubs").select("id, code, club_translations(locale, name, short_name)").eq("competition_id", PREMIER_COMPETITION_ID)) as unknown as
      ({ id: string } & NonNullable<ClubRow["clubs"]>)[];
    return rows.map((row) => ({ club_id: row.id, clubs: row }));
  }
  return must(await db.from("season_clubs").select("club_id, clubs(code, club_translations(locale, name, short_name))").eq("season_id", seasonId)) as unknown as ClubRow[];
}

export async function loadClubs(seasonId: string, competition: Competition = "serie-a"): Promise<Club[]> {
  const rows = await clubRows(seasonId, competition);
  return rows.map((row) => {
    const names = row.clubs?.club_translations ?? [];
    const label = names.find((item) => item.locale === "it") ?? names[0];
    const code = row.clubs?.code ?? "";
    return { id: row.club_id, code, name: label?.name ?? code, short: label?.short_name ?? code.slice(0, 3).toUpperCase() };
  }).sort((left, right) => left.name.localeCompare(right.name, "it"));
}

export type RealMatchRow = {
  id: string;
  gameweek_id: string;
  home_club_id: string;
  away_club_id: string;
  kickoff_at: string;
  status: string;
  home_goals: number | null;
  away_goals: number | null;
  postponed: boolean | null;
  hold_status: string | null;
};

export function heldRow(row: { postponed?: boolean | null; hold_status?: string | null }) {
  return Boolean(row.postponed) || row.hold_status === "postponed" || row.hold_status === "suspended";
}

export async function loadRealMatches(gameweekIds: string[]) {
  const db = createAdminSupabase();
  const result = await readAllChunks<RealMatchRow>(gameweekIds, (chunk, from, to) => db
    .from("real_matches")
    .select("id, gameweek_id, home_club_id, away_club_id, kickoff_at, status, home_goals, away_goals, postponed, hold_status")
    .in("gameweek_id", chunk)
    .order("id")
    .range(from, to));
  return must(result);
}

/** L'ultima annotazione delle partite rinviate vista a scelte aperte, per turno. */
async function loadHeldSeen(tournamentId: string) {
  const db = createAdminSupabase();
  const rows = must(await db.from("survivor_events").select("id, detail").eq("tournament_id", tournamentId).eq("kind", "turn.held").order("id")) as { detail: { turnId?: string; clubIds?: string[] } | null }[];
  return new Map(rows.flatMap((row) => (row.detail?.turnId ? [[row.detail.turnId, row.detail.clubIds ?? []] as const] : [])));
}

type TurnRow = { id: string; number: number; gameweek_id: string | null; matchday?: number | null; deadline_at: string; locked_at: string | null; settled_at: string | null };

const time = (value: string | null) => (value ? new Date(value).getTime() : null);

/** Le partite di Serie A spostate lontano dalla loro giornata, anche se nessuno le ha segnate rinviate. */
export function movedMatches(rows: readonly RealMatchRow[]) {
  const weeks = new Map<string, RealMatchRow[]>();
  for (const row of rows) weeks.set(row.gameweek_id, [...(weeks.get(row.gameweek_id) ?? []), row]);
  return new Set([...weeks.values()].flatMap((week) => {
    const moved = movedKickoffs(week.map((row) => Date.parse(row.kickoff_at)));
    return week.filter((_, index) => moved[index]).map((row) => row.id);
  }));
}

async function loadTurns(tournament: Tournament): Promise<Turn[]> {
  const db = createAdminSupabase();
  const rows = must(await db.from("survivor_turns").select("*").eq("tournament_id", tournament.id).order("number")) as TurnRow[];
  if (rows.length === 0) return [];

  const matches = new Map<string, TurnMatch[]>(rows.map((row) => [row.id, []]));
  const numbers = new Map<string, number>();
  if (tournament.isTest) {
    const found = must(await readAllChunks<{ id: string; turn_id: string; position: number; home_club_id: string; away_club_id: string; home_goals: number | null; away_goals: number | null; held: boolean }>(
      rows.map((row) => row.id),
      (chunk, from, to) => db.from("survivor_test_matches").select("*").in("turn_id", chunk).order("turn_id").order("position").range(from, to),
    ));
    for (const match of found) {
      matches.get(match.turn_id)?.push({
        id: match.id,
        homeClubId: match.home_club_id,
        awayClubId: match.away_club_id,
        homeGoals: match.home_goals,
        awayGoals: match.away_goals,
        finished: match.home_goals !== null && match.away_goals !== null,
        held: match.held,
        kickoffAt: null,
      });
    }
  } else if (tournament.competition === "premier") {
    const real = await premierRows(tournament.premierSeason ?? "");
    const turnOf = new Map(rows.map((row) => [row.matchday, row.id]));
    for (const match of [...real].sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at))) {
      matches.get(turnOf.get(match.matchday) ?? "")?.push({
        id: match.id,
        homeClubId: match.home_club_id,
        awayClubId: match.away_club_id,
        homeGoals: match.home_goals,
        awayGoals: match.away_goals,
        finished: match.status === "finished",
        held: match.admin_held ?? match.held,
        kickoffAt: Date.parse(match.kickoff_at),
        live: null,
      });
    }
  } else {
    const gameweekIds = rows.flatMap((row) => (row.gameweek_id ? [row.gameweek_id] : []));
    // I gol provvisori servono solo ai turni chiusi e non ancora giudicati.
    const waiting = rows.flatMap((row) => (row.gameweek_id && !row.settled_at && (row.locked_at || new Date(row.deadline_at).getTime() <= Date.now()) ? [row.gameweek_id] : []));
    const [real, weeks, readings] = await Promise.all([
      loadRealMatches(gameweekIds),
      db.from("gameweeks").select("id, number").eq("season_id", tournament.seasonId),
      waiting.length > 0
        ? db.from("vote_imports").select("source_note").in("gameweek_id", waiting).eq("source", PROVISIONAL_SOURCE)
        : Promise.resolve({ data: [], error: null }),
    ]);
    const live = new Map((must(readings) as { source_note: string }[]).flatMap((row) => Object.entries(readScores(row.source_note))));
    for (const week of must(weeks) as { id: string; number: number }[]) numbers.set(week.id, week.number);
    const turnOf = new Map(rows.map((row) => [row.gameweek_id, row.id]));
    const moved = movedMatches(real);
    for (const match of [...real].sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at))) {
      matches.get(turnOf.get(match.gameweek_id) ?? "")?.push({
        id: match.id,
        homeClubId: match.home_club_id,
        awayClubId: match.away_club_id,
        homeGoals: match.home_goals,
        awayGoals: match.away_goals,
        finished: match.status === "finished",
        held: heldRow(match) || moved.has(match.id),
        kickoffAt: new Date(match.kickoff_at).getTime(),
        live: match.status === "finished" ? null : live.get(match.id) ?? null,
      });
    }
  }

  return rows.map((row) => {
    const list = matches.get(row.id) ?? [];
    // Finché il turno non è chiuso, la chiusura segue gli orari veri di oggi.
    const kickoffs = list.filter((match) => !match.held && match.kickoffAt !== null).map((match) => match.kickoffAt!);
    const deadline = tournament.isTest
      ? NO_DEADLINE
      : row.locked_at === null && kickoffs.length > 0 ? Math.min(...kickoffs) : new Date(row.deadline_at).getTime();
    return {
      id: row.id,
      number: row.number,
      matchday: row.gameweek_id ? numbers.get(row.gameweek_id) ?? null : row.matchday ?? null,
      deadlineAt: deadline,
      lockedAt: time(row.locked_at),
      settledAt: time(row.settled_at),
      matches: list,
    };
  });
}

export async function loadSnapshot(tournamentId: string): Promise<Snapshot> {
  const db = createAdminSupabase();
  const row = must(await db.from("survivor_tournaments").select("*").eq("id", tournamentId).maybeSingle()) as TournamentRow | null;
  if (!row) throw fail("Torneo non trovato.", 404);
  const tournament = tournamentOf(row);
  const [clubs, turns, playerRows, inviteRows, heldSeen] = await Promise.all([
    loadClubs(tournament.seasonId, tournament.competition),
    loadTurns(tournament),
    readAllRows<{ id: string; user_id: string | null; nickname: string | null; invite_code: string; entered_at: string }>((from, to) => db
      .from("survivor_players").select("id, user_id, nickname, invite_code, entered_at").eq("tournament_id", tournamentId).order("id").range(from, to)),
    readAllRows<{ id: string; inviter_player_id: string; invitee_user_id: string; qualified_at: string | null }>((from, to) => db
      .from("survivor_invites").select("id, inviter_player_id, invitee_user_id, qualified_at").eq("tournament_id", tournamentId).order("id").range(from, to)),
    loadHeldSeen(tournamentId),
  ]);
  const players = must(playerRows);
  const invites = must(inviteRows);
  // Anche chi si è registrato da un invito ma non è ancora entrato ha un nome.
  const userIds = [...new Set([...players.flatMap((player) => (player.user_id ? [player.user_id] : [])), ...invites.map((invite) => invite.invitee_user_id)])];
  const [profiles, pathRows] = await Promise.all([
    readAllChunks<{ id: string; display_name: string; email: string | null }>(userIds, (chunk, from, to) => db
      .from("profiles").select("id, display_name, email").in("id", chunk).order("id").range(from, to)),
    readAllChunks<{ id: string; player_id: string; slot: number; status: "alive" | "out"; eliminated_turn: number | null; paid: boolean; excluded_at: string | null; claimed_at: string | null; created_at: string }>(
      players.map((player) => player.id),
      (chunk, from, to) => db.from("survivor_paths").select("id, player_id, slot, status, eliminated_turn, paid, excluded_at, claimed_at, created_at").in("player_id", chunk).order("id").range(from, to),
    ),
  ]);
  const profile = new Map(must(profiles).map((item) => [item.id, item]));
  const paths = must(pathRows);
  const pathIds = paths.map((path) => path.id);
  const [picks, rebuys] = await inParallel([0, 1], async (which) => which === 0
    ? readAllChunks<Record<string, unknown>>(pathIds, (chunk, from, to) => db
      .from("survivor_picks").select("id, path_id, turn_id, club_id, cycle, outcome").in("path_id", chunk).order("id").range(from, to))
    : readAllChunks<Record<string, unknown>>(pathIds, (chunk, from, to) => db
      .from("survivor_rebuys").select("id, path_id, eliminated_turn, paid").in("path_id", chunk).order("id").range(from, to)));

  return {
    tournament,
    clubs,
    turns: turns.map((turn) => ({ ...turn, heldSeen: heldSeen.get(turn.id) ?? [] })),
    players: players.map((player) => ({
      id: player.id,
      userId: player.user_id,
      name: (player.user_id ? profile.get(player.user_id)?.display_name : player.nickname) || "Giocatore",
      email: player.user_id ? profile.get(player.user_id)?.email ?? null : null,
      inviteCode: player.invite_code,
      enteredAt: new Date(player.entered_at).getTime(),
    })),
    paths: paths.map((path) => ({
      id: path.id,
      playerId: path.player_id,
      slot: path.slot,
      status: path.status,
      eliminatedTurn: path.eliminated_turn,
      paid: path.paid,
      excluded: path.excluded_at !== null || !path.claimed_at,
      removed: path.excluded_at !== null,
      unclaimed: !path.claimed_at,
      createdAt: new Date(path.created_at).getTime(),
    })),
    invites: invites.map((invite) => ({
      id: invite.id,
      inviterPlayerId: invite.inviter_player_id,
      inviteeUserId: invite.invitee_user_id,
      inviteeName: profile.get(invite.invitee_user_id)?.display_name || "Giocatore",
      qualifiedAt: time(invite.qualified_at),
    })),
    picks: must(picks).map((pick) => ({
      id: pick.id as string,
      pathId: pick.path_id as string,
      turnId: pick.turn_id as string,
      clubId: pick.club_id as string,
      cycle: pick.cycle as number,
      outcome: pick.outcome as PickOutcome,
    })),
    rebuys: must(rebuys).map((rebuy) => ({
      id: rebuy.id as string,
      pathId: rebuy.path_id as string,
      eliminatedTurn: rebuy.eliminated_turn as number,
      paid: Boolean(rebuy.paid),
    })),
  };
}
