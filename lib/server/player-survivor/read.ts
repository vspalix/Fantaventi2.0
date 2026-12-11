// Tiri, gol e cartellini da PitchAPI, per i soli calciatori scelti nei turni chiusi.
import { assertExternalCall, realExternalCallsAllowed } from "@/lib/outbound";
import { apiSeason, matchPlayer, matchReady, plainName, playerNumbers, type ApiEvent, type ApiPlayer, type ApiShot } from "@/lib/player-survivor/pitch";
import { reportError } from "@/lib/server/error-report";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { DB_NOT_READY, fail, listTournaments, loadState, loadWeek, matchOf, must, type State, type TurnRow } from "./store";

const BASE = "https://api.pitchapi.dev";

type ApiMatch = { id: string; status: string; home_team: { id: string; name: string }; away_team: { id: string; name: string }; score_home: number | null; score_away: number | null };

/** Come si chiede un dato alla fonte; nelle prove si passa una finta, senza rete. */
export type Source = <T>(path: string) => Promise<T>;

async function get<T>(path: string): Promise<T> {
  assertExternalCall("PitchAPI");
  const key = (process.env.PITCHAPI_API_KEY ?? "").trim();
  if (!key) throw fail("Manca la chiave PITCHAPI_API_KEY sul server: i tiri si possono solo scrivere a mano.");
  const response = await fetch(`${BASE}${path}`, { headers: { "X-API-KEY": key }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const body = await response.json().catch(() => null) as { data?: T; error?: { code?: string } } | null;
  if (!response.ok || !body?.data) throw new Error(`PitchAPI: risposta ${response.status} ${body?.error?.code ?? ""}`.trim());
  return body.data;
}

async function seasonMatches(seasonId: string, get: Source) {
  const db = createAdminSupabase();
  const season = (must(await db.from("seasons").select("code").eq("id", seasonId).maybeSingle()) ?? null) as { code: string } | null;
  const { leagues } = await get<{ leagues: { id: string; name: string; country_code: string }[] }>("/v1/leagues");
  const league = leagues.find((item) => item.name === "Serie A" && item.country_code === "ITA");
  if (!season || !league) throw new Error("PitchAPI: Serie A non trovata.");
  const { matches } = await get<{ matches: ApiMatch[] }>(`/v1/leagues/${league.id}/matches?season=${encodeURIComponent(apiSeason(season.code))}`);
  return matches;
}

/**
 * Legge i dati di un turno chiuso. Le righe scritte a mano non si toccano mai; quelle già lette si
 * rifanno solo con `again`. Una partita con dati incompleti si salta e si riprova al giro dopo.
 */
export async function readTurn(state: State, turn: TurnRow, again = false, source: Source = get) {
  const week = await loadWeek(state.tournament.season_id, turn.gameweek_id);
  const done = new Set(state.results.filter((row) => row.turn_id === turn.id && (row.source === "manual" || !again)).map((row) => row.player_id));
  const wanted = [...new Set(state.picks.filter((pick) => pick.turn_id === turn.id).map((pick) => pick.player_id))]
    .flatMap((id) => {
      const player = week.players.get(id);
      const match = player ? matchOf(week, player.clubId) : null;
      return player && match && !done.has(id) ? [{ player, match }] : [];
    });
  if (wanted.length === 0) return { read: 0, waiting: 0 };

  const api = await seasonMatches(state.tournament.season_id, source);
  const same = (clubId: string, name: string) => plainName(week.clubs.get(clubId) ?? "") === plainName(name);
  const db = createAdminSupabase();
  let read = 0;
  let waiting = 0;
  for (const match of new Set(wanted.map((item) => item.match))) {
    const mine = wanted.filter((item) => item.match === match);
    const found = api.find((item) => same(match.home_club_id, item.home_team.name) && same(match.away_club_id, item.away_team.name));
    if (!found || found.status !== "finished") {
      waiting += mine.length;
      continue;
    }
    const [shotData, eventData, playerData] = await Promise.all([
      source<{ periods: { shots: ApiShot[] }[] }>(`/v1/matches/${found.id}/shots`),
      source<{ events: ApiEvent[] }>(`/v1/matches/${found.id}/events`),
      source<{ player: { id: string; name: string }; team_id: string }[]>(`/v1/matches/${found.id}/players`),
    ]);
    const shots = shotData.periods.flatMap((period) => period.shots);
    if (!matchReady(shots, found.score_home, found.score_away) || playerData.length === 0) {
      waiting += mine.length;
      continue;
    }
    const squad: ApiPlayer[] = playerData.map((item) => ({ id: item.player.id, name: item.player.name, teamId: item.team_id }));
    const rows = mine.map(({ player }) => {
      const teamId = player.clubId === match.home_club_id ? found.home_team.id : found.away_team.id;
      const hit = matchPlayer(player.name, squad.filter((item) => item.teamId === teamId));
      const numbers = hit ? playerNumbers(hit.id, shots, eventData.events) : { goals: 0, cards: 0, shots: 0 };
      return { turn_id: turn.id, player_id: player.id, found: Boolean(hit), ...numbers, source: "auto", read_at: new Date().toISOString() };
    });
    must(await db.from("ps_results").upsert(rows, { onConflict: "turn_id,player_id" }));
    read += rows.length;
  }
  return { read, waiting };
}

/** Con la sveglia dei voti: chiude le scelte alla scadenza e legge le partite finite. */
export async function advancePlayerSurvivorSafely() {
  try {
    const db = createAdminSupabase();
    for (const row of await listTournaments()) {
      if (row.status !== "open") continue;
      const state = await loadState(row.id);
      const turn = state.turns.find((item) => !item.settled_at);
      if (!turn) continue;
      // I tornei di prova li chiude solo l'admin.
      if (!turn.locked_at) {
        if (row.is_test || new Date(turn.deadline_at).getTime() > Date.now()) continue;
        must(await db.from("ps_turns").update({ locked_at: new Date().toISOString() }).eq("id", turn.id));
      }
      if (realExternalCallsAllowed() && process.env.PITCHAPI_API_KEY) await readTurn(state, turn);
    }
  } catch (error) {
    // Finché le tabelle non ci sono, non è un guasto.
    if (error instanceof Error && error.message === DB_NOT_READY) return;
    await reportError("Player Survivor: giro automatico", error);
  }
}
