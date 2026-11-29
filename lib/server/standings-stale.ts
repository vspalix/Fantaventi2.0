// Segnare le leghe «da ricalcolare» per le classifiche salvate. Sta da solo perché lo chiama
// chi modifica le leghe, e il calcolo (saved-standings) a sua volta dipende da quel codice.
import { reportError } from "@/lib/server/error-report";
import { inChunks, readAllChunks } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

/** Leghe per scrittura quando se ne segnano molte. */
const MARK_BATCH = 500;

/** Il file `20261129090000_classifiche_salvate.sql` non è ancora stato eseguito. */
export function missingStandingsTables(message: string) {
  return /(league_standings_state|league_week_scores|mark_league_standings_stale|claim_stale_league_standings|save_league_|relation .*league_standings)/i.test(message)
    && /schema cache|could not find|does not exist|PGRST20|42883|42P01/i.test(message);
}

export class MissingStandingsTables extends Error {}

export function checkStandingsQuery(error: { message: string } | null) {
  if (!error) return;
  if (missingStandingsTables(error.message)) throw new MissingStandingsTables(error.message);
  throw new Error(error.message);
}

export async function markStale(admin: ReturnType<typeof createAdminSupabase>, leagueIds: string[]) {
  for (const part of inChunks(leagueIds, MARK_BATCH)) {
    checkStandingsQuery((await admin.rpc("mark_league_standings_stale", { p_league_ids: part })).error);
  }
}

/**
 * Da chiamare dopo che in una lega è cambiato qualcosa che muove la classifica (regole, giornate,
 * squadre, rose). Non fa mai fallire l'operazione che la chiama.
 */
export async function markLeagueStandingsStale(leagueIds: string[]) {
  if (leagueIds.length === 0) return;
  try {
    await markStale(createAdminSupabase(), [...new Set(leagueIds)]);
  } catch (error) {
    if (!(error instanceof MissingStandingsTables)) void reportError("Classifiche salvate: leghe da ricalcolare", error);
  }
}

/** Le leghe in cui giocano le squadre indicate: da leggere prima di toglierle. Non fa mai fallire. */
export async function leaguesOfTeams(teamIds: string[]) {
  if (teamIds.length === 0) return [];
  try {
    const admin = createAdminSupabase();
    const { data, error } = await readAllChunks(teamIds, (ids, from, to) => admin
      .from("private_league_members")
      .select("private_league_id")
      .in("fantasy_team_id", ids)
      .order("private_league_id")
      .order("fantasy_team_id")
      .range(from, to));
    if (error) throw new Error(error.message);
    return [...new Set(data.map((row) => row.private_league_id as string))];
  } catch (error) {
    void reportError("Classifiche salvate: leghe di una squadra", error);
    return [];
  }
}
