// L'elenco degli iscritti che l'admin si manda su Telegram: chi è entrato, chi ha detto di aver pagato
// e chi ha creato l'account da quando c'è il torneo senza ancora entrare.
import { FAKE_NOTICE, realNotificationsAllowed } from "@/lib/outbound";
import { listPlatformUsers, type PlatformUserRow } from "@/lib/server/platform-users";
import { sendSurvivorList, type SurvivorListPerson } from "@/lib/server/telegram-alert";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { COMPETITIONS } from "@/lib/survivor/competition";
import type { Snapshot } from "@/lib/survivor/engine";
import { isReferralSlot } from "@/lib/survivor/rules";
import { fail, loadSnapshot, must } from "./store";

type User = Pick<PlatformUserRow, "id" | "email" | "firstName" | "lastName" | "phone" | "displayName" | "createdAt">;

/** Solo i percorsi a pagamento contano per la quota; quelli tolti dall'admin non compaiono. */
export function entryList(snapshot: Pick<Snapshot, "players" | "paths">, users: User[], since: number) {
  const byId = new Map(users.map((user) => [user.id, user]));
  const person = (user: User | undefined, name: string, at: number, payment: SurvivorListPerson["payment"]): SurvivorListPerson => ({
    username: user?.displayName || name,
    fullName: [user?.firstName, user?.lastName].filter(Boolean).join(" "),
    email: user?.email ?? "",
    phone: user?.phone ?? "",
    at,
    payment,
  });
  const real = snapshot.players.filter((player) => player.userId !== null);
  const entered = [...real].sort((a, b) => a.enteredAt - b.enteredAt).flatMap((player) => {
    const paths = snapshot.paths.filter((path) => path.playerId === player.id && !path.removed && !isReferralSlot(path.slot));
    if (paths.length === 0) return [];
    const payment = paths.every((path) => path.paid) ? "confirmed" as const : paths.every((path) => path.paid || !path.unclaimed) ? "claimed" as const : "no" as const;
    return [person(byId.get(player.userId!), player.name, player.enteredAt, payment)];
  });
  const inside = new Set(real.map((player) => player.userId));
  const outside = users
    .filter((user) => !inside.has(user.id) && user.createdAt !== null && Date.parse(user.createdAt) >= since)
    .map((user) => person(user, "Giocatore", Date.parse(user.createdAt!), null))
    .sort((a, b) => a.at - b.at);
  return { entered, outside };
}

export async function sendEntryList(tournamentId: string) {
  const [snapshot, users, row] = await Promise.all([
    loadSnapshot(tournamentId),
    listPlatformUsers(),
    createAdminSupabase().from("survivor_tournaments").select("created_at").eq("id", tournamentId).maybeSingle(),
  ]);
  const created = must(row) as { created_at: string } | null;
  if (!created) throw fail("Torneo non trovato.", 404);
  const list = entryList(snapshot, users, Date.parse(created.created_at));
  const result = await sendSurvivorList(COMPETITIONS[snapshot.tournament.competition ?? "serie-a"].name, list.entered, list.outside);
  if (result.sent) return;
  if (!realNotificationsAllowed()) throw fail(FAKE_NOTICE, 409);
  throw fail("Telegram non ha accettato il messaggio. Riprova tra poco.", 502);
}
