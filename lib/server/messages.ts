// Area superadmin, «Messaggi»: un solo invio per notifica sul telefono, campanella nell'app ed email.
// Chi chiama deve aver già controllato che l'utente sia super admin.

import { messageIssue, messageLink, type Audience, type MessageDraft, type RecipientList, type SendResult } from "@/lib/admin-messages";
import { completeTemplates, EDITABLE_KINDS } from "@/lib/notification-templates";
import { FAKE_NOTICE, logFake, realNotificationsAllowed } from "@/lib/outbound";
import { listBroadcastLeagues, recipientIds, sendBroadcast } from "@/lib/server/broadcast";
import { writeAdminAudit } from "@/lib/server/audit";
import { reportError } from "@/lib/server/error-report";
import { leagueTeamIds } from "@/lib/server/league-members";
import { survivorInGame, survivorMissing } from "@/lib/server/matchday-notices";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { listTournamentRows, loadSnapshot } from "@/lib/server/survivor/store";
import type { Competition } from "@/lib/survivor/competition";
import { sendPushToEveryone, sendPushToUsers, webPushReady } from "@/lib/server/web-push";
import { createAdminSupabase } from "@/lib/supabase/admin";

function httpError(message: string, status: number) {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

export function emailReady() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM);
}

export async function loadAudience(leagueId: string | null): Promise<Audience> {
  const admin = createAdminSupabase();
  if (!leagueId) {
    const [people, devices] = await Promise.all([
      admin.from("profiles").select("id", { count: "exact", head: true }),
      admin.from("push_subscriptions").select("endpoint", { count: "exact", head: true }),
    ]);
    if (people.error) throw new Error(people.error.message);
    return { people: people.count ?? 0, devices: devices.count ?? 0 };
  }
  const ids = (await recipientIds(leagueId)).map((person) => person.id);
  const devices = await readAllChunks(ids, (part, from, to) => admin
    .from("push_subscriptions")
    .select("endpoint")
    .in("user_id", part)
    .order("endpoint")
    .range(from, to));
  return { people: ids.length, devices: devices.error ? 0 : devices.data.length };
}

/** Chi è in gioco in Survivor o in Last Man Standing, e chi di loro non ha ancora scelto; se non si legge, i tasti dei gruppi non ci sono. */
async function survivorUserIds(competition: Competition, now = Date.now()) {
  const alive = new Set<string>();
  const todo = new Set<string>();
  try {
    const open = (await listTournamentRows(competition)).filter((row) => row.status === "open" && !row.is_test);
    const snapshots = await Promise.all(open.map((row) => loadSnapshot(row.id)));
    for (const snapshot of snapshots) {
      for (const id of survivorInGame(snapshot)) alive.add(id);
      for (const id of survivorMissing(snapshot, now)?.userIds ?? []) todo.add(id);
    }
  } catch (error) {
    void reportError("Messaggi: giocatori di Survivor", error);
    alive.clear();
    todo.clear();
  }
  return { alive, todo };
}

/** L'elenco di «Scelgo io»: gli utenti veri, con notifiche accese e gruppi. */
export async function loadRecipients(): Promise<RecipientList> {
  const admin = createAdminSupabase();
  const [profiles, devices, leagues, teams, survivors, standing] = await Promise.all([
    readAllRows((from, to) => admin.from("profiles").select("id, email, display_name").order("id").range(from, to)),
    readAllRows((from, to) => admin.from("push_subscriptions").select("endpoint, user_id").order("endpoint").range(from, to)),
    listBroadcastLeagues(),
    readAllRows((from, to) => admin.from("fantasy_teams").select("id, user_id").order("id").range(from, to)),
    survivorUserIds("serie-a"),
    survivorUserIds("premier"),
  ]);
  const failed = profiles.error ?? teams.error;
  if (failed) throw new Error(failed.message);
  const owner = new Map(teams.data.map((row) => [row.id as string, row.user_id as string]));
  const memberships = new Map<string, Set<string>>();
  await Promise.all(leagues.map(async (league) => {
    for (const teamId of await leagueTeamIds(admin, league.id)) {
      const userId = owner.get(teamId);
      if (!userId) continue;
      if (!memberships.has(userId)) memberships.set(userId, new Set());
      memberships.get(userId)!.add(league.id);
    }
  }));
  const count = new Map<string, number>();
  for (const row of devices.error ? [] : devices.data) count.set(row.user_id as string, (count.get(row.user_id as string) ?? 0) + 1);
  const people = profiles.data
    // Gli account di prova non sono persone a cui scrivere.
    .filter((row) => !String(row.email ?? "").endsWith("@fantaventi.test"))
    .map((row) => ({
      id: row.id as string,
      name: String(row.display_name ?? "").trim() || String(row.email ?? "").split("@")[0] || "Senza nome",
      email: String(row.email ?? ""),
      devices: count.get(row.id as string) ?? 0,
      leagueIds: [...(memberships.get(row.id as string) ?? [])],
      survivor: survivors.alive.has(row.id as string),
      lms: standing.alive.has(row.id as string),
      survivorTodo: survivors.todo.has(row.id as string),
      lmsTodo: standing.todo.has(row.id as string),
    }))
    .sort((left, right) => left.name.localeCompare(right.name, "it"));
  return { people, leagues };
}

/** I testi degli avvisi che partono da soli durante le partite. */
export async function loadAutoAlerts() {
  const admin = createAdminSupabase();
  const saved = await admin.from("notification_templates").select("kind, title, body, enabled").order("kind");
  if (saved.error) {
    if (!/notification_templates|schema cache|could not find|relation/i.test(saved.error.message)) throw new Error(saved.error.message);
    return { ready: false, templates: completeTemplates([]).filter((item) => EDITABLE_KINDS.includes(item.kind)) };
  }
  return { ready: true, templates: completeTemplates(saved.data ?? []).filter((item) => EDITABLE_KINDS.includes(item.kind)) };
}

export function parseMessage(input: unknown): MessageDraft & { test: boolean } {
  const body = (input ?? {}) as { title?: unknown; message?: unknown; leagueId?: unknown; userIds?: unknown; channels?: Record<string, unknown>; link?: unknown; test?: unknown; confirm?: unknown };
  const draft: MessageDraft = {
    title: typeof body.title === "string" ? body.title.trim() : "",
    message: typeof body.message === "string" ? body.message.trim() : "",
    leagueId: typeof body.leagueId === "string" && body.leagueId ? body.leagueId : null,
    // Qualunque cosa arrivi in userIds resta una scelta per persona: se è vuota o sbagliata si rifiuta.
    link: messageLink(body.link),
    userIds: body.userIds === undefined || body.userIds === null
      ? null
      : [...new Set((Array.isArray(body.userIds) ? body.userIds : []).filter((id): id is string => typeof id === "string" && id !== ""))],
    channels: {
      push: body.channels?.push === true,
      inbox: body.channels?.inbox === true,
      email: body.channels?.email === true,
    },
  };
  const issue = messageIssue(draft);
  if (issue) throw httpError(issue, 400);
  const test = body.test === true;
  if (!test && body.confirm !== true) throw httpError("Conferma l'invio prima di scriverlo a tutti.", 400);
  return { ...draft, test };
}

export async function sendMessage(input: unknown, self: { id: string; email: string | null }): Promise<SendResult> {
  const { title, message, channels, test, leagueId, userIds, link } = parseMessage(input);
  // Si controlla tutto prima di spedire il primo canale: niente invii a metà per un'impostazione mancante.
  if (!realNotificationsAllowed()) {
    logFake("Messaggio agli utenti", `non inviato. ${title} | ${message}`);
    throw httpError(FAKE_NOTICE, 409);
  }
  if (channels.push && !webPushReady()) throw httpError("Le notifiche sul telefono non sono pronte: mancano le chiavi su Vercel.", 409);
  if (channels.email && !emailReady()) throw httpError("L'email non è configurata sul server.", 409);

  const result: SendResult = { people: test ? 1 : 0, inbox: 0, mailed: 0, push: null, pushFailed: false };
  if (channels.inbox || channels.email) {
    const sent = await sendBroadcast({
      subject: title,
      message,
      leagueId: test ? null : leagueId,
      userIds: test ? null : userIds,
      inbox: channels.inbox,
      email: channels.email,
      testUserId: test ? self.id : null,
      testEmail: test ? self.email : null,
    });
    result.people = sent.recipients;
    result.inbox = sent.inbox;
    result.mailed = sent.mailed;
  }
  if (channels.push) {
    try {
      const payload = { title, body: message, url: link ?? "/leghe" };
      const sent = test
        ? await sendPushToUsers([self.id], payload)
        : userIds
          ? await sendPushToUsers(userIds, payload)
          : leagueId
          ? await sendPushToUsers((await recipientIds(leagueId)).map((person) => person.id), payload)
          : await sendPushToEveryone(payload);
      result.push = { sent: sent.sent, skipped: sent.skipped };
    } catch (error) {
      // Se qualcosa è già arrivato, un errore generico farebbe ripetere anche quello.
      if (!channels.inbox && !channels.email) throw error;
      void reportError("Messaggi: notifica sul telefono", error);
      result.pushFailed = true;
    }
  }
  // Nel registro solo gli invii veri, non le prove mandate a sé stessi.
  if (!test) {
    await writeAdminAudit(self.id, {
      action: "message.send",
      targetType: leagueId ? "league" : "platform",
      targetId: leagueId,
      detail: { title, people: result.people, to: userIds ? "scelti" : leagueId ? "lega" : "tutti" },
    });
  }
  return result;
}
