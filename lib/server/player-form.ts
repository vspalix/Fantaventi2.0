// Media, ultimi voti, prossima partita e indisponibili della stagione.
// Solo letture, solo dati uguali per tutti.
import type { RulesetDefinition } from "@/lib/engine/calculator";
import { nextMatches, summarizePlayers, type FormStat, type PlayerAvailabilityMark, type PlayerFormData } from "@/lib/player-form";
import { getCurrentSeason, loadCatalog } from "@/lib/server/catalog";
import { inParallel, readAllRows } from "@/lib/server/read-all";
import { shared, SHARED_TAGS } from "@/lib/server/shared-cache";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { PlayerRole } from "@/lib/types";

/** `weekList`: le giornate calcolate come «codice:numero», separate da virgole. */
async function queryNumbers(seasonId: string, weekList: string) {
  const admin = createAdminSupabase();
  const weeks = weekList
    ? weekList.split(",").map((item) => {
      const [id, number] = item.split(":");
      return { id, number: Number(number) };
    })
    : [];
  const [season, catalog] = await Promise.all([
    admin.from("seasons").select("rulesets(definition)").eq("id", seasonId).single(),
    loadCatalog(seasonId),
  ]);
  if (season.error) throw new Error(season.error.message);
  const ruleset = Array.isArray(season.data.rulesets) ? season.data.rulesets[0] : season.data.rulesets;
  const definition = ((ruleset as { definition?: unknown } | null)?.definition ?? {}) as RulesetDefinition;
  const roles = new Map<string, PlayerRole>(catalog.players.map((player) => [player.id, player.role]));
  // Una giornata alla volta, poche insieme: ognuna sta quasi sempre in una pagina.
  const pages = await inParallel(weeks, async (week) => {
    const read = await readAllRows((from, to) => admin
      .from("player_gameweek_stats")
      .select("player_id, voto, goals, assists, yellow_cards, red_cards, penalties_scored, penalties_missed, penalties_saved, own_goals, goals_conceded, postponed")
      .eq("gameweek_id", week.id)
      .order("id")
      .range(from, to));
    if (read.error) throw new Error(read.error.message);
    return read.data.map((row): FormStat => ({
      matchday: week.number,
      playerId: row.player_id as string,
      role: roles.get(row.player_id as string) ?? "MID",
      voto: row.voto === null || row.voto === undefined ? null : Number(row.voto),
      goals: Number(row.goals ?? 0),
      assists: Number(row.assists ?? 0),
      yellowCards: Number(row.yellow_cards ?? 0),
      redCards: Number(row.red_cards ?? 0),
      penaltiesScored: Number(row.penalties_scored ?? 0),
      penaltiesMissed: Number(row.penalties_missed ?? 0),
      penaltiesSaved: Number(row.penalties_saved ?? 0),
      ownGoals: Number(row.own_goals ?? 0),
      goalsConceded: Number(row.goals_conceded ?? 0),
      postponed: Boolean(row.postponed),
    }));
  });
  return summarizePlayers(weeks.map((week) => week.number), pages.flat(), roles, definition);
}

// L'elenco delle giornate calcolate fa parte della chiave: un calcolo nuovo si vede subito,
// una correzione dei voti entro dieci minuti.
const sharedNumbers = shared(SHARED_TAGS.playerForm, 10 * 60, queryNumbers);

export async function loadPlayerForm(now = Date.now()): Promise<PlayerFormData> {
  const admin = createAdminSupabase();
  const season = await getCurrentSeason(admin);
  const weeks = await admin
    .from("gameweeks")
    .select("id, number, status, deadline_at")
    .eq("season_id", season.id)
    .order("number", { ascending: true });
  if (weeks.error) throw new Error(weeks.error.message);
  const rows = weeks.data ?? [];
  const settled = rows.filter((week) => week.status === "scored" || week.status === "final");
  const upcoming = rows.find((week) => (
    week.status !== "scored" && week.status !== "final" && Date.parse(String(week.deadline_at)) > now
  ));
  const matchday = upcoming ? Number(upcoming.number) : null;
  const [players, catalog, matches, marks] = await Promise.all([
    sharedNumbers(season.id, settled.map((week) => `${week.id}:${week.number}`).join(",")),
    loadCatalog(season.id),
    upcoming
      ? admin.from("real_matches").select("home_club_id, away_club_id, postponed, hold_status").eq("gameweek_id", upcoming.id)
      : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
    matchday === null
      ? Promise.resolve({ data: [] as Record<string, unknown>[], error: null })
      : readAllRows<Record<string, unknown>>((from, to) => admin
        .from("player_availability")
        .select("player_id, status, play_probability, reason")
        .eq("matchday", matchday)
        .order("player_id")
        .range(from, to)),
  ]);
  if (matches.error) throw new Error(matches.error.message);
  if (marks.error) throw new Error(marks.error.message);
  const shortNames = new Map(catalog.clubs.map((club) => [club.id, club.shortName]));
  return {
    matchday,
    players,
    next: nextMatches((matches.data ?? []).map((match) => ({
      homeClubId: match.home_club_id as string,
      awayClubId: match.away_club_id as string,
      held: Boolean(match.postponed) || (Boolean(match.hold_status) && match.hold_status !== "none"),
    })), shortNames),
    availability: Object.fromEntries((marks.data ?? []).map((mark): [string, PlayerAvailabilityMark] => [mark.player_id as string, {
      status: mark.status as PlayerAvailabilityMark["status"],
      playProbability: mark.play_probability == null ? null : Number(mark.play_probability),
      reason: typeof mark.reason === "string" ? mark.reason : null,
    }])),
  };
}
