// Calendario e risultati di Premier: la pagina di Sky, salvata in premier_matches.
import { randomUUID } from "node:crypto";
import { assertExternalCall, realExternalCallsAllowed } from "@/lib/outbound";
import { PREMIER_COMPETITION_ID } from "@/lib/premier/clubs";
import { parsePremier, type PremierFixture } from "@/lib/premier/matches";
import { readAllRows } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { premierSeason } from "@/lib/survivor/competition";

export const SKY_PREMIER_URL = "https://sport.sky.it/calcio/premier-league/calendario-risultati";

const SYNCED_KEY = "premier_synced_at";
/** Senza partite in corso gli orari si rileggono ogni tanto; a partite iniziate, a ogni sveglia. */
const CALENDAR_EVERY = 6 * 3_600_000;
const RESULTS_EVERY = 10 * 60_000;

export type PremierRow = {
  id: string;
  season: string;
  matchday: number;
  home_club_id: string;
  away_club_id: string;
  kickoff_at: string;
  status: "scheduled" | "finished";
  home_goals: number | null;
  away_goals: number | null;
  held: boolean;
  /** Il rinvio deciso dall'admin; null = decide il calendario. */
  admin_held: boolean | null;
  /** Il risultato l'ha scritto l'admin: la lettura non lo cambia. */
  admin_score: boolean;
};

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function premierRows(season: string): Promise<PremierRow[]> {
  const db = createAdminSupabase();
  return check(await readAllRows<PremierRow>((from, to) => db
    .from("premier_matches").select("*").eq("season", season).order("id").range(from, to)
    // Con un segnale Next non ricorda la risposta: nella stessa pagina si legge prima e dopo l'aggiornamento da Sky.
    .abortSignal(new AbortController().signal)));
}

/** Scrive solo le partite nuove o cambiate, senza toccare quello che ha deciso l'admin. */
export async function savePremier(fixtures: PremierFixture[], now = Date.now()) {
  const db = createAdminSupabase();
  const season = premierSeason(now);
  const clubs = check(await db.from("clubs").select("id, code").eq("competition_id", PREMIER_COMPETITION_ID)) as { id: string; code: string }[];
  const ids = new Map(clubs.map((club) => [club.code, club.id]));
  const known = new Map((await premierRows(season)).map((row) => [`${row.home_club_id}:${row.away_club_id}`, row]));
  const changed = fixtures.flatMap((fixture) => {
    const home = ids.get(fixture.home);
    const away = ids.get(fixture.away);
    if (!home || !away) throw new Error(`Squadra di Premier assente nel database: ${home ? fixture.away : fixture.home}.`);
    const old = known.get(`${home}:${away}`);
    const next: PremierRow = {
      id: old?.id ?? randomUUID(),
      season,
      matchday: fixture.matchday,
      home_club_id: home,
      away_club_id: away,
      kickoff_at: new Date(fixture.kickoffAt).toISOString(),
      status: old?.admin_score ? old.status : fixture.finished ? "finished" : "scheduled",
      home_goals: old?.admin_score ? old.home_goals : fixture.goals?.[0] ?? null,
      away_goals: old?.admin_score ? old.away_goals : fixture.goals?.[1] ?? null,
      held: fixture.held,
      admin_held: old?.admin_held ?? null,
      admin_score: old?.admin_score ?? false,
    };
    const same = old
      && old.matchday === next.matchday
      && new Date(old.kickoff_at).getTime() === fixture.kickoffAt
      && old.status === next.status
      && old.home_goals === next.home_goals
      && old.away_goals === next.away_goals
      && old.held === next.held;
    return same ? [] : [next];
  });
  for (let from = 0; from < changed.length; from += 100) {
    check(await db.from("premier_matches").upsert(changed.slice(from, from + 100), { onConflict: "season,home_club_id,away_club_id" }));
  }
  check(await db.from("platform_settings").upsert({ key: SYNCED_KEY, value: new Date(now).toISOString(), updated_at: new Date(now).toISOString(), updated_by: null }));
  return changed.length;
}

export async function syncPremier(now = Date.now()) {
  assertExternalCall("Calendario di Premier su Sky");
  const response = await fetch(SKY_PREMIER_URL, {
    cache: "no-store",
    headers: { "user-agent": "Fantaventi/1.0" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Sky Sport ha risposto ${response.status}.`);
  const fixtures = parsePremier(await response.text());
  // Una pagina cambiata o a metà non deve riscrivere il calendario.
  if (fixtures.length < 300) throw new Error("Il calendario di Premier su Sky non è completo. Riprova tra poco.");
  return savePremier(fixtures, now);
}

/** Con la sveglia: rilegge solo quando serve. Sul PC le fonti esterne sono bloccate e non si fa niente. */
export async function syncPremierIfDue(now = Date.now()) {
  if (!realExternalCallsAllowed()) return;
  const db = createAdminSupabase();
  const saved = check(await db.from("platform_settings").select("value").eq("key", SYNCED_KEY).maybeSingle()) as { value: unknown } | null;
  const last = typeof saved?.value === "string" ? Date.parse(saved.value) : 0;
  const age = now - (Number.isNaN(last) ? 0 : last);
  if (age < RESULTS_EVERY) return;
  if (age < CALENDAR_EVERY) {
    const waiting = check(await db.from("premier_matches").select("id")
      .eq("season", premierSeason(now)).eq("status", "scheduled").eq("held", false)
      .lte("kickoff_at", new Date(now).toISOString()).limit(1)) as unknown[];
    if (waiting.length === 0) return;
  }
  await syncPremier(now);
}

export type PremierEdit = { held?: boolean; goals?: [number, number]; auto?: boolean };

/** Correzione a mano di una partita; `auto` torna a quello che dice il calendario alla prossima lettura. */
export async function editPremierMatch(matchId: string, edit: PremierEdit) {
  const patch: Partial<PremierRow> = {};
  if (edit.auto) Object.assign(patch, { admin_held: null, admin_score: false });
  else {
    if (edit.held !== undefined) patch.admin_held = edit.held;
    if (edit.goals) {
      if (!edit.goals.every((value) => Number.isInteger(value) && value >= 0 && value < 100)) {
        throw Object.assign(new Error("Il risultato è fatto da due numeri interi."), { status: 400 });
      }
      Object.assign(patch, { status: "finished", home_goals: edit.goals[0], away_goals: edit.goals[1], admin_score: true });
    }
  }
  if (Object.keys(patch).length === 0) return;
  const db = createAdminSupabase();
  check(await db.from("premier_matches").update(patch).eq("id", matchId));
}
