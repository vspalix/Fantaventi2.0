import { NO_DEADLINE } from "@/lib/survivor/engine";
import { competitionOf, type Competition } from "@/lib/survivor/competition";
import { must } from "@/lib/server/survivor/store";
import { shared, SHARED_TAGS } from "@/lib/server/shared-cache";
import { createAdminSupabase } from "@/lib/supabase/admin";

/** Per ogni campionato: «open» se un torneo vero accetta ancora iscritti, «closed» se è già partito, «none» se non c'è. */
export type EntryStatus = Record<Competition, "open" | "closed" | "none">;

type Start = { competition: Competition; startsAt: number | null };

/** Uguale per tutti: i tornei veri aperti e quando parte il loro primo turno (null: non ancora fissato). */
async function queryStarts(): Promise<Start[]> {
  const db = createAdminSupabase();
  const tournaments = must(await db.from("survivor_tournaments").select("id, competition").eq("status", "open").eq("is_test", false)) as { id: string; competition: string | null }[];
  if (tournaments.length === 0) return [];
  const turns = must(await db.from("survivor_turns").select("tournament_id, deadline_at, locked_at").eq("number", 1).in("tournament_id", tournaments.map((row) => row.id))) as
    { tournament_id: string; deadline_at: string; locked_at: string | null }[];
  return tournaments.map((tournament) => {
    const first = turns.find((turn) => turn.tournament_id === tournament.id);
    const deadline = first ? Date.parse(first.deadline_at) : null;
    const at = first?.locked_at ? Date.parse(first.locked_at) : deadline !== null && deadline < NO_DEADLINE ? deadline : null;
    return { competition: competitionOf(tournament.competition), startsAt: at };
  });
}

const sharedStarts = shared(SHARED_TAGS.survivorEntry, 60, queryStarts);

export async function readEntryStatus(now = Date.now()): Promise<EntryStatus> {
  const starts = await sharedStarts();
  const statusOf = (competition: Competition) => {
    const mine = starts.filter((item) => item.competition === competition);
    if (mine.length === 0) return "none" as const;
    return mine.some((item) => item.startsAt === null || now < item.startsAt) ? "open" as const : "closed" as const;
  };
  return { "serie-a": statusOf("serie-a"), premier: statusOf("premier") };
}
