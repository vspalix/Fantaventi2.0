// Player Survivor: letture. Di FantaVenti si leggono soltanto profili, giornate, partite e calciatori.
import { inChunks, readAllRows } from "@/lib/server/read-all";
import { heldRow, loadClubs, loadRealMatches, type RealMatchRow } from "@/lib/server/survivor/store";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Outcome, Role } from "@/lib/player-survivor/rules";

export const DB_NOT_READY = "Il database di Player Survivor non è ancora pronto.";

export function fail(message: string, status = 409) {
  return Object.assign(new Error(message), { status });
}

export function missingTables(message: string) {
  return /\bps_/i.test(message) && /could not find|schema cache|does not exist/i.test(message);
}

export function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (!result.error) return result.data;
  if (missingTables(result.error.message)) throw fail(DB_NOT_READY);
  throw new Error(result.error.message);
}

export type TournamentRow = { id: string; season_id: string; name: string; start_matchday: number; status: "draft" | "open" | "finished"; is_test: boolean; winners: string[] | null; created_at: string };
export type TurnRow = { id: string; tournament_id: string; number: number; gameweek_id: string; deadline_at: string; locked_at: string | null; settled_at: string | null };
export type EntryRow = { id: string; tournament_id: string; user_id: string; status: "alive" | "out"; eliminated_turn: number | null; created_at: string };
export type PickRow = { id: string; entry_id: string; turn_id: string; slot: number; player_id: string; outcome: Outcome };
export type ResultRow = { turn_id: string; player_id: string; found: boolean; goals: number; cards: number; shots: number; source: "auto" | "manual" };

export async function listTournaments() {
  const db = createAdminSupabase();
  return must(await db.from("ps_tournaments").select("*").order("created_at", { ascending: false })) as TournamentRow[];
}

export async function loadState(id: string) {
  const db = createAdminSupabase();
  const tournament = (must(await db.from("ps_tournaments").select("*").eq("id", id).maybeSingle()) ?? null) as TournamentRow | null;
  if (!tournament) throw fail("Torneo non trovato.", 404);
  const turns = must(await db.from("ps_turns").select("*").eq("tournament_id", id).order("number")) as TurnRow[];
  const entries = must(await readAllRows<EntryRow>((from, to) => db.from("ps_entries").select("*").eq("tournament_id", id).order("id").range(from, to)));
  const picks: PickRow[] = [];
  const results: ResultRow[] = [];
  for (const chunk of inChunks(turns.map((turn) => turn.id))) {
    picks.push(...must(await readAllRows<PickRow>((from, to) => db.from("ps_picks").select("*").in("turn_id", chunk).order("id").range(from, to))));
    results.push(...must(await readAllRows<ResultRow>((from, to) => db.from("ps_results").select("*").in("turn_id", chunk).order("turn_id").order("player_id").range(from, to))));
  }
  return { tournament, turns, entries, picks, results };
}

export type State = Awaited<ReturnType<typeof loadState>>;

export type ListedPlayer = { id: string; name: string; role: Role; clubId: string };

export type Week = {
  number: number;
  clubs: Map<string, string>;
  /** Tutto il listone dei tre ruoli, valido in quella giornata. */
  players: Map<string, ListedPlayer>;
  matches: RealMatchRow[];
};

/** Calciatori, club e partite di una giornata. */
export async function loadWeek(seasonId: string, gameweekId: string): Promise<Week> {
  const db = createAdminSupabase();
  const week = (must(await db.from("gameweeks").select("number").eq("id", gameweekId).maybeSingle()) ?? null) as { number: number } | null;
  if (!week) throw fail("Giornata non trovata.", 404);
  const [clubs, matches, registrations] = await Promise.all([
    loadClubs(seasonId),
    loadRealMatches([gameweekId]),
    readAllRows<{ player_id: string; club_id: string; role: string; effective_from_gameweek: number | null; effective_to_gameweek: number | null; players: { full_name: string } | null }>((from, to) => db
      .from("player_registrations")
      .select("player_id, club_id, role, effective_from_gameweek, effective_to_gameweek, players(full_name)")
      .eq("season_id", seasonId)
      .in("role", ["DEF", "MID", "FWD"])
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: never[] | null; error: { message: string } | null }>),
  ]);
  const players = new Map<string, ListedPlayer>();
  for (const row of must(registrations)) {
    if ((row.effective_from_gameweek ?? 1) > week.number) continue;
    if (row.effective_to_gameweek != null && row.effective_to_gameweek < week.number) continue;
    players.set(row.player_id, { id: row.player_id, name: row.players?.full_name ?? "?", role: row.role as Role, clubId: row.club_id });
  }
  return { number: week.number, clubs: new Map(clubs.map((club) => [club.id, club.name])), players, matches };
}

/** La partita di un club nella giornata; `null` se non gioca o è rinviata. */
export function matchOf(week: Week, clubId: string) {
  const match = week.matches.find((item) => item.home_club_id === clubId || item.away_club_id === clubId);
  return match && !heldRow(match) ? match : null;
}

export async function loadNames(userIds: string[]) {
  const db = createAdminSupabase();
  const names = new Map<string, string>();
  for (const chunk of inChunks(userIds)) {
    const rows = must(await db.from("profiles").select("id, display_name").in("id", chunk)) as { id: string; display_name: string | null }[];
    for (const row of rows) names.set(row.id, row.display_name || "Giocatore");
  }
  return names;
}
