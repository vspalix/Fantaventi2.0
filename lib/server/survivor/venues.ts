// Locali col QR: letture e scritture. Finché le tabelle non ci sono nel database, la funzione resta spenta.
import { randomUUID } from "node:crypto";
import { readAllRows } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { InvitedPerson } from "@/lib/survivor/ambassador";
import { competitionOf, type Competition } from "@/lib/survivor/competition";
import { started, startsAt, type Snapshot } from "@/lib/survivor/engine";
import { codeKey } from "@/lib/survivor/invite";
import { broughtBy } from "@/lib/survivor/referrals";
import { cleanVenueCode, venueCodeFrom } from "@/lib/survivor/venue";
import { readArchivedTournaments } from "@/lib/server/platform-settings";
import { fail, listTournamentRows, loadSnapshot, missingTables, must } from "./store";

type VenueRow = { id: string; name: string; code: string; active: boolean };
type InviteRow = { id: string; venue_id: string; tournament_id: string; user_id: string };
type PayoutRow = { id: string; venue_id: string; tournament_id: string };
export type Venue = { id: string; name: string; code: string };

/** Il locale di un codice, solo se è attivo. */
export async function venueByCode(raw: string | null | undefined): Promise<Venue | null> {
  const code = cleanVenueCode(raw);
  if (!code) return null;
  const result = await createAdminSupabase().from("survivor_venues").select("id, name, code, active").eq("code", code).maybeSingle();
  if (result.error && missingTables(result.error.message)) return null;
  const row = must(result) as VenueRow | null;
  return row?.active ? { id: row.id, name: row.name, code: row.code } : null;
}

/** Ricorda da quale locale arriva chi entra. */
export async function recordVenueInvite(tournamentId: string, venueId: string, userId: string, now: number) {
  const { error } = await createAdminSupabase().from("survivor_venue_invites")
    .insert({ id: randomUUID(), venue_id: venueId, tournament_id: tournamentId, user_id: userId, created_at: new Date(now).toISOString() });
  // Due tocchi insieme: la persona è già segnata.
  if (error && !/duplicate key|23505/i.test(error.message)) must({ data: null, error });
}

/** Per gli Ambassador: il codice scelto non deve essere quello di un locale. */
export async function venueHasCode(code: string) {
  const result = await createAdminSupabase().from("survivor_venues").select("id").eq("code", code).maybeSingle();
  if (result.error && missingTables(result.error.message)) return false;
  return Boolean(must(result));
}

/** I codici già scelti dai locali e dagli Ambassador: quelli automatici dei giocatori non li devono ripetere. */
export async function reservedCodes(): Promise<string[]> {
  const db = createAdminSupabase();
  const found = await Promise.all([
    db.from("survivor_venues").select("code"),
    db.from("survivor_ambassadors").select("code").neq("status", "rejected"),
  ]);
  return found.flatMap((result) => (result.error && missingTables(result.error.message) ? [] : (must(result) as { code: string }[]).map((row) => row.code)));
}

// ---------- Pannello admin ----------

export type VenueTournament = {
  id: string;
  name: string;
  competition: Competition;
  isTest: boolean;
  paid: boolean;
  people: InvitedPerson[];
};

export type AdminVenue = Venue & { active: boolean; tournaments: VenueTournament[] };

export type VenueAdminView = { ready: boolean; venues: AdminVenue[] };

/** Si conta con la stessa regola degli inviti tra giocatori: confermato chi ha la quota «Pagato». */
function peopleOf(snapshot: Snapshot, venueId: string, invites: InviteRow[], now: number): InvitedPerson[] {
  const names = new Map(snapshot.players.flatMap((player) => (player.userId ? [[player.userId, player.name] as const] : [])));
  const found = broughtBy({
    players: snapshot.players,
    paths: snapshot.paths,
    invites: invites.map((invite) => ({ id: invite.id, inviterPlayerId: venueId, inviteeUserId: invite.user_id, inviteeName: names.get(invite.user_id) ?? "Giocatore", qualifiedAt: null })),
  }, started(snapshot, now)).get(venueId);
  return [
    ...(found?.confirmed ?? []).map((name) => ({ name, paid: true })),
    ...(found?.waiting ?? []).map((name) => ({ name, paid: false })),
  ].sort((a, b) => a.name.localeCompare(b.name, "it"));
}

export async function venueAdminList(now = Date.now()): Promise<VenueAdminView> {
  const db = createAdminSupabase();
  const first = await readAllRows<VenueRow>((from, to) => db.from("survivor_venues").select("*").order("id").range(from, to));
  if (first.error && missingTables(first.error.message)) return { ready: false, venues: [] };
  const venues = must(first);
  const [inviteRows, payoutRows, tournamentRows, archived] = await Promise.all([
    readAllRows<InviteRow>((from, to) => db.from("survivor_venue_invites").select("*").order("id").range(from, to)),
    readAllRows<PayoutRow>((from, to) => db.from("survivor_venue_payouts").select("*").order("id").range(from, to)),
    listTournamentRows(),
    readArchivedTournaments(),
  ]);
  const invites = must(inviteRows);
  const payouts = must(payoutRows);
  const used = new Set(invites.map((invite) => invite.tournament_id));
  // Dal torneo più recente; quelli in archivio non si mostrano più.
  const tournaments = tournamentRows.filter((row) => used.has(row.id) && !archived.includes(row.id));
  const snapshots = new Map(await Promise.all(tournaments.map(async (row) => [row.id, await loadSnapshot(row.id)] as const)));
  return {
    ready: true,
    venues: venues.map((venue) => ({
      id: venue.id,
      name: venue.name,
      code: venue.code,
      active: venue.active,
      tournaments: tournaments.flatMap((row) => {
        const mine = invites.filter((invite) => invite.venue_id === venue.id && invite.tournament_id === row.id);
        const people = mine.length > 0 ? peopleOf(snapshots.get(row.id)!, venue.id, mine, now) : [];
        if (people.length === 0) return [];
        return [{
          id: row.id,
          name: row.name,
          competition: competitionOf(row.competition),
          isTest: row.is_test,
          paid: payouts.some((payout) => payout.venue_id === venue.id && payout.tournament_id === row.id),
          people,
        }];
      }),
    })).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "it")),
  };
}

export async function createVenue(actorId: string, rawName: unknown, now = Date.now()) {
  const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 60) throw fail("Scrivi il nome del locale, da 2 a 60 caratteri.", 400);
  const db = createAdminSupabase();
  // Il codice non deve essere di nessun altro: locali, giocatori e richieste Ambassador.
  const [venues, players, asked] = await Promise.all([
    readAllRows<{ code: string }>((from, to) => db.from("survivor_venues").select("code").order("id").range(from, to)),
    readAllRows<{ invite_code: string }>((from, to) => db.from("survivor_players").select("invite_code").order("id").range(from, to)),
    db.from("survivor_ambassadors").select("code").neq("status", "rejected"),
  ]);
  const ambassadors = asked.error && missingTables(asked.error.message) ? [] : must(asked) as { code: string }[];
  const taken = [...must(venues).map((row) => row.code), ...must(players).map((row) => row.invite_code), ...ambassadors.map((row) => row.code)];
  must(await db.from("survivor_venues").insert({ id: randomUUID(), name, code: venueCodeFrom(name, taken.map(codeKey)), active: true, created_at: new Date(now).toISOString(), created_by: actorId }));
}

/** Spento, il QR non porta più iscritti; quelli già portati restano. */
export async function setVenueActive(id: string, active: boolean) {
  must(await createAdminSupabase().from("survivor_venues").update({ active }).eq("id", id));
}

export async function setVenuePaid(actorId: string, id: string, tournamentId: string, paid: boolean, now = Date.now()) {
  const db = createAdminSupabase();
  must(await db.from("survivor_venue_payouts").delete().eq("venue_id", id).eq("tournament_id", tournamentId));
  if (paid) must(await db.from("survivor_venue_payouts").insert({ id: randomUUID(), venue_id: id, tournament_id: tournamentId, paid_at: new Date(now).toISOString(), paid_by: actorId }));
}
