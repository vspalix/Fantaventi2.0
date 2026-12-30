// Ambassador: letture e scritture. Finché la tabella non c'è nel database, la funzione resta spenta.
import { randomUUID } from "node:crypto";
import { cleanName, cleanPhone } from "@/lib/registration";
import { reportError } from "@/lib/server/error-report";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { sendTelegramMessage } from "@/lib/server/telegram-alert";
import { sendPushToUsers } from "@/lib/server/web-push";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { cleanAmbassadorCode, type AmbassadorStatus, type AmbassadorView, type InvitedPerson } from "@/lib/survivor/ambassador";
import { COMPETITIONS, competitionOf, type Competition } from "@/lib/survivor/competition";
import { startsAt, started, type Snapshot } from "@/lib/survivor/engine";
import { codeKey } from "@/lib/survivor/invite";
import { broughtBy } from "@/lib/survivor/referrals";
import { beforeStart, isReferralSlot } from "@/lib/survivor/rules";
import { readArchivedTournaments } from "@/lib/server/platform-settings";
import { fail, listTournamentRows, loadSnapshot, missingTables, must } from "./store";
import { venueHasCode } from "./venues";

type Row = { id: string; tournament_id: string; player_id: string; code: string; status: AmbassadorStatus; requested_at: string; paid_at: string | null };
type Profile = { id: string; first_name?: string | null; last_name?: string | null; phone?: string | null; display_name: string | null };

/** Senza la tabella non c'è nessun Ambassador; ogni altro errore resta un errore. */
function unlessMissing<T>(result: { data: T; error: { message: string } | null }) {
  if (result.error && missingTables(result.error.message)) return null;
  return must(result);
}

/** La richiesta di un iscritto. `undefined`: la funzione non è ancora accesa. */
async function rowOf(playerId: string) {
  const result = await createAdminSupabase().from("survivor_ambassadors").select("*").eq("player_id", playerId).maybeSingle();
  if (result.error && missingTables(result.error.message)) return undefined;
  return must(result) as Row | null;
}

export async function ambassadorStatusOf(playerId: string) {
  return (await rowOf(playerId))?.status ?? null;
}

/** Per chi non è ancora nel torneo serve solo sapere se la tabella c'è. */
const NOBODY = "00000000-0000-0000-0000-000000000000";

/** Chi ha già un percorso in regalo non può cambiare strada: avrebbe regalo e compenso. */
function mayApply(snapshot: Snapshot, playerId: string, row: Row | null, now: number) {
  return snapshot.tournament.status === "open"
    && beforeStart(now, startsAt(snapshot))
    && (!row || row.status === "rejected")
    && !snapshot.paths.some((path) => path.playerId === playerId && isReferralSlot(path.slot));
}

function invitedBy(snapshot: Snapshot, playerId: string, now: number): InvitedPerson[] {
  const found = broughtBy(snapshot, started(snapshot, now)).get(playerId);
  return [
    ...(found?.confirmed ?? []).map((name) => ({ name, paid: true })),
    ...(found?.waiting ?? []).map((name) => ({ name, paid: false })),
  ].sort((a, b) => a.name.localeCompare(b.name, "it"));
}

export async function ambassadorScreen(snapshot: Snapshot, userId: string, now: number): Promise<AmbassadorView | null> {
  const me = snapshot.players.find((player) => player.userId === userId);
  // Si può chiedere anche senza iscriversi alla competizione.
  const playerId = me?.id ?? NOBODY;
  const row = await rowOf(playerId);
  if (row === undefined) return null;
  const canApply = mayApply(snapshot, playerId, row, now);
  // Niente da mostrare a chi non può chiedere e non ha una richiesta viva.
  if (!canApply && (!row || row.status === "rejected")) return null;
  const profile = canApply
    ? must(await createAdminSupabase().from("profiles").select("first_name, last_name, phone").eq("id", userId).maybeSingle()) as Profile | null
    : null;
  return {
    canApply,
    status: row?.status ?? null,
    code: row?.code ?? null,
    people: row?.status === "approved" ? invitedBy(snapshot, playerId, now) : [],
    form: canApply ? { firstName: profile?.first_name ?? "", lastName: profile?.last_name ?? "", phone: profile?.phone ?? "" } : null,
  };
}

/** Il codice non deve essere di nessun altro, né usato né richiesto. */
async function assertCodeFree(code: string, playerId: string) {
  const db = createAdminSupabase();
  const [players, asked, ofVenue] = await Promise.all([
    readAllRows<{ id: string; invite_code: string }>((from, to) => db.from("survivor_players").select("id, invite_code").order("id").range(from, to)),
    db.from("survivor_ambassadors").select("player_id").eq("code", code).neq("status", "rejected"),
    venueHasCode(code),
  ]);
  const taken = ofVenue
    || must(players).some((player) => player.id !== playerId && codeKey(player.invite_code) === code)
    || (must(asked) as { player_id: string }[]).some((row) => row.player_id !== playerId);
  if (taken) throw fail("Questo codice è già preso: scegline un altro.");
}

export async function requestAmbassador(userId: string, tournamentId: string, input: { firstName?: string; lastName?: string; phone?: string; code?: string }, now = Date.now()) {
  const snapshot = await loadSnapshot(tournamentId);
  if (snapshot.tournament.isTest && !(await isSuperAdmin(userId).catch(() => false))) throw fail("Torneo non trovato.", 404);
  const me = snapshot.players.find((player) => player.userId === userId);
  const row = await rowOf(me?.id ?? NOBODY);
  if (row === undefined) throw fail("Gli Ambassador non sono ancora attivi.");
  if (row && row.status !== "rejected") throw fail("Hai già inviato la richiesta.");
  if (!mayApply(snapshot, me?.id ?? NOBODY, row, now)) throw fail("Ora non puoi più diventare Ambassador: il torneo è iniziato o hai già un percorso in regalo.");

  const firstName = cleanName(input.firstName, "Il nome");
  const lastName = cleanName(input.lastName, "Il cognome");
  const phone = cleanPhone(input.phone);
  if (!firstName || !lastName || !phone) throw fail("Servono nome, cognome e cellulare.", 400);
  const code = cleanAmbassadorCode(input.code);
  if (!code) throw fail("Il codice deve avere da 4 a 20 lettere o numeri.", 400);
  await assertCodeFree(code, me?.id ?? NOBODY);
  // Il codice vive nella scheda del torneo, senza percorsi e quindi senza quota.
  // Importato qui: il servizio di Survivor usa a sua volta questo file.
  const playerId = me?.id ?? await (await import("./service")).addPlayer(tournamentId, userId, null, now);

  const db = createAdminSupabase();
  must(await db.from("profiles").update({ first_name: firstName, last_name: lastName, phone }).eq("id", userId));
  const values = { code, status: "pending", requested_at: new Date(now).toISOString(), decided_at: null, decided_by: null, paid_at: null };
  const { error } = row
    ? await db.from("survivor_ambassadors").update(values).eq("id", row.id)
    : await db.from("survivor_ambassadors").insert({ id: randomUUID(), tournament_id: tournamentId, player_id: playerId, ...values });
  if (error && /duplicate key|23505/i.test(error.message)) throw fail("Questo codice è già preso: scegline un altro.");
  must({ data: null, error });
  await notifyAdmins(`${firstName} ${lastName}`, COMPETITIONS[snapshot.tournament.competition ?? "serie-a"].name);
}

/** Notifica e Telegram: un di più, la richiesta resta anche se non partono. */
async function notifyAdmins(person: string, game: string) {
  const escaped = person.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const body = `Ambassador da approvare: ${person} (${game})`;
  await Promise.all([
    (async () => {
      const admins = must(await createAdminSupabase().from("profiles").select("id").eq("platform_role", "super_admin")) as { id: string }[];
      await sendPushToUsers(admins.map((admin) => admin.id), { title: "Nuovo Ambassador", body, url: "/admin/ambassador" });
    })().catch((error: unknown) => reportError("Avviso agli admin: Ambassador", error)),
    sendTelegramMessage(`<b>Ambassador da approvare</b>\n${escaped} · ${game}`)
      .catch((error: unknown) => reportError("Avviso Telegram: Ambassador", error)),
  ]);
}

// ---------- Pannello admin ----------

export type AdminAmbassador = {
  id: string;
  name: string;
  competition: Competition;
  tournament: string;
  isTest: boolean;
  code: string;
  paid: boolean;
  people: InvitedPerson[];
};

export type AmbassadorAdminView = { ready: boolean; pending: AdminAmbassador[]; approved: AdminAmbassador[] };

export async function ambassadorAdminList(now = Date.now()): Promise<AmbassadorAdminView> {
  const db = createAdminSupabase();
  const found = unlessMissing(await readAllRows<Row>((from, to) => db.from("survivor_ambassadors").select("*").order("id").range(from, to)));
  if (!found) return { ready: false, pending: [], approved: [] };
  const [listed, archived] = await Promise.all([listTournamentRows(), readArchivedTournaments()]);
  const rows = found.filter((row) => row.status !== "rejected" && !archived.includes(row.tournament_id));
  const tournaments = new Map(listed.map((row) => [row.id, row]));
  const ids = [...new Set(rows.map((row) => row.tournament_id))];
  const snapshots = new Map(await Promise.all(ids.map(async (id) => [id, await loadSnapshot(id)] as const)));
  const userOf = (row: Row) => snapshots.get(row.tournament_id)?.players.find((player) => player.id === row.player_id);
  const profiles = new Map(must(await readAllChunks<Profile>(
    rows.flatMap((row) => userOf(row)?.userId ?? []),
    (chunk, from, to) => db.from("profiles").select("id, first_name, last_name, display_name").in("id", chunk).order("id").range(from, to),
  )).map((profile) => [profile.id, profile]));

  const list = rows.sort((a, b) => a.requested_at.localeCompare(b.requested_at)).map((row) => {
    const tournament = tournaments.get(row.tournament_id);
    const player = userOf(row);
    const profile = player?.userId ? profiles.get(player.userId) : undefined;
    const snapshot = snapshots.get(row.tournament_id)!;
    return {
      status: row.status,
      id: row.id,
      name: [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || player?.name || "Giocatore",
      competition: competitionOf(tournament?.competition),
      tournament: tournament?.name ?? "Torneo",
      isTest: Boolean(tournament?.is_test),
      code: row.code,
      paid: row.paid_at !== null,
      people: invitedBy(snapshot, row.player_id, now),
    };
  });
  return {
    ready: true,
    pending: list.filter((item) => item.status === "pending"),
    approved: list.filter((item) => item.status === "approved").sort((a, b) => b.people.length - a.people.length || a.name.localeCompare(b.name, "it")),
  };
}

/** Per il riquadro della Dashboard: una lettura sola. Null finché la funzione è spenta. */
export async function ambassadorCounts() {
  const db = createAdminSupabase();
  const rows = unlessMissing(await readAllRows<{ status: AmbassadorStatus }>((from, to) => db.from("survivor_ambassadors").select("status").order("id").range(from, to)));
  if (!rows) return null;
  return { pending: rows.filter((row) => row.status === "pending").length, approved: rows.filter((row) => row.status === "approved").length };
}

async function adminRow(id: string) {
  const row = must(await createAdminSupabase().from("survivor_ambassadors").select("*").eq("id", id).maybeSingle()) as Row | null;
  if (!row) throw fail("Richiesta non trovata.", 404);
  return row;
}

export async function decideAmbassador(actorId: string, id: string, approve: boolean, now = Date.now()) {
  const row = await adminRow(id);
  if (row.status !== "pending") throw fail("Questa richiesta è già stata decisa.");
  const db = createAdminSupabase();
  if (approve) {
    await assertCodeFree(row.code, row.player_id);
    // Da qui il suo codice è quello scelto.
    must(await db.from("survivor_players").update({ invite_code: row.code }).eq("id", row.player_id));
  }
  must(await db.from("survivor_ambassadors").update({ status: approve ? "approved" : "rejected", decided_at: new Date(now).toISOString(), decided_by: actorId }).eq("id", id));
  must(await db.from("survivor_events").insert({ tournament_id: row.tournament_id, path_id: null, actor_id: actorId, kind: approve ? "ambassador.approved" : "ambassador.rejected", detail: { playerId: row.player_id } }));
  // Importato qui: il servizio di Survivor usa a sua volta questo file.
  if (!approve) await (await import("./service")).releaseGifts(row.tournament_id, row.player_id, now);
}

export async function setAmbassadorPaid(actorId: string, id: string, paid: boolean, now = Date.now()) {
  const row = await adminRow(id);
  if (row.status !== "approved") throw fail("Prima va approvato.");
  const db = createAdminSupabase();
  must(await db.from("survivor_ambassadors").update({ paid_at: paid ? new Date(now).toISOString() : null }).eq("id", id));
  must(await db.from("survivor_events").insert({ tournament_id: row.tournament_id, path_id: null, actor_id: actorId, kind: "ambassador.paid", detail: { playerId: row.player_id, paid } }));
}
