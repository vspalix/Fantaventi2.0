// Due avvisi che partono con la sveglia dei voti:
// - «Giornata iniziata»: PROVA richiesta per il solo 4/12/2026, poi non parte più;
// - Survivor e Last Man Standing: «scegli la squadra», qualche ora prima della chiusura, a chi non ha scelto.
// Ogni persona riceve ciascun avviso una volta sola (chiavi in engagement_notices).
import { logSkippedJob, realNotificationsAllowed } from "@/lib/outbound";
import { reportError } from "@/lib/server/error-report";
import { claimNotices } from "@/lib/server/lineup-reminder";
import { closingWords } from "@/lib/server/lineup-reminder-plan";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { listTournamentRows, loadSnapshot, missingTables } from "@/lib/server/survivor/store";
import { readSurvivorAlerts } from "@/lib/server/platform-settings";
import { writeSyncLog } from "@/lib/server/system-settings";
import { romeParts } from "@/lib/server/vote-schedule";
import { sendPushToUsers, type PushPayload } from "@/lib/server/web-push";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { currentTurn, turnClosed, type Snapshot } from "@/lib/survivor/engine";
import { ALERT_DEFAULT_LEAD, defaultAlerts, englishAlert, fillAlert, LAST_CALL_MINUTES, type SurvivorAlertSettings } from "@/lib/survivor/alerts";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { untilText } from "@/lib/survivor/when";

const HOUR = 3_600_000;

/** Il giorno della prova «Giornata iniziata» (data italiana). */
export const START_NOTICE_DATE = "2026-12-04";
/** Oltre questo tempo dalla chiusura la giornata non è più «appena iniziata». */
const START_NOTICE_WINDOW = 3 * HOUR;

export function startNoticeDue(deadline: number, now: number) {
  return romeParts(deadline).date === START_NOTICE_DATE && now >= deadline && now - deadline <= START_NOTICE_WINDOW;
}

/** Un testo per persona, secondo i giochi a cui partecipa. */
export function startNoticeGroups(gameweek: number, lineupUsers: readonly string[], survivorUsers: readonly string[]) {
  const lineups = new Set(lineupUsers);
  const survivors = new Set(survivorUsers);
  const title = `Giornata ${gameweek} iniziata`;
  const groups: { userIds: string[]; payload: PushPayload }[] = [
    {
      userIds: [...lineups].filter((id) => !survivors.has(id)),
      payload: { title, body: "Formazioni chiuse: segui la giornata in diretta.", url: "/leghe" },
    },
    {
      userIds: [...survivors].filter((id) => !lineups.has(id)),
      payload: { title, body: "Scelte chiuse: guarda chi hanno preso gli altri.", url: "/survivor" },
    },
    {
      userIds: [...lineups].filter((id) => survivors.has(id)),
      payload: { title, body: "Formazioni e scelte chiuse: segui la giornata in diretta.", url: "/giochi" },
    },
  ];
  return groups.filter((group) => group.userIds.length > 0);
}

/** Chi è ancora in gioco in un torneo. */
export function survivorInGame(snapshot: Snapshot) {
  const owner = new Map(snapshot.players.map((player) => [player.id, player.userId]));
  const users = snapshot.paths
    .filter((path) => path.status === "alive" && !path.excluded)
    .flatMap((path) => owner.get(path.playerId) ?? []);
  return [...new Set(users)];
}

/** Chi non ha ancora scelto nel turno aperto, senza guardare l'orario; null se non c'è un turno su cui scegliere. */
export function survivorMissing(snapshot: Snapshot, now: number) {
  const { tournament } = snapshot;
  if (tournament.status !== "open" || tournament.isTest) return null;
  const turn = currentTurn(snapshot);
  if (!turn || turn.matches.length === 0 || turnClosed(turn, now)) return null;
  const picked = new Set(snapshot.picks.filter((pick) => pick.turnId === turn.id).map((pick) => pick.pathId));
  const owner = new Map(snapshot.players.map((player) => [player.id, player.userId]));
  const users = snapshot.paths
    .filter((path) => path.status === "alive" && !path.excluded && !picked.has(path.id))
    .flatMap((path) => owner.get(path.playerId) ?? []);
  return users.length > 0 ? { turn, userIds: [...new Set(users)] } : null;
}

const MINUTE = 60_000;
/** Dopo questo limite la scelta è troppo vicina alla chiusura perché l'avviso serva. */
const LAST_MOMENT = 5 * MINUTE;

/** L'avviso va mandato adesso? Sì da `leadMinutes` prima della chiusura (la sveglia gira ogni 15 minuti) fino a pochi minuti prima. */
export function alertWindowOpen(now: number, deadline: number, leadMinutes: number) {
  return now >= deadline - leadMinutes * MINUTE - MINUTE && now <= deadline - LAST_MOMENT;
}

/** Chi va avvisato adesso di scegliere la squadra, oppure null. */
export function survivorPending(snapshot: Snapshot, now: number, leadMinutes = ALERT_DEFAULT_LEAD) {
  const missing = survivorMissing(snapshot, now);
  return missing && alertWindowOpen(now, missing.turn.deadlineAt, leadMinutes) ? missing : null;
}

export function survivorReminderText(
  deadline: number,
  now: number,
  competition: Competition = "serie-a",
  settings: Pick<SurvivorAlertSettings, "title" | "body" | "lastTitle" | "lastBody"> | null = null,
  lastCall = false,
): PushPayload {
  const game = COMPETITIONS[competition];
  const texts = settings ?? defaultAlerts(competition);
  const values = { closing: closingWords(deadline, now), game: game.name };
  return {
    title: fillAlert(lastCall ? texts.lastTitle : texts.title, values),
    body: fillAlert(lastCall ? texts.lastBody : texts.body, values),
    url: game.path,
    english: englishAlert(untilText(deadline, now, "en"), competition, lastCall),
  };
}

/** Avvisa solo chi non ha già ricevuto questo avviso. */
async function sendOnce(prefix: string, userIds: string[], payload: PushPayload, ttlSeconds: number) {
  if (userIds.length === 0) return null;
  const admin = createAdminSupabase();
  const mine = await claimNotices(admin, userIds.map((id) => `${prefix}:${id}`));
  const fresh = userIds.filter((id) => mine.has(`${prefix}:${id}`));
  if (fresh.length === 0) return null;
  const result = await sendPushToUsers(fresh, payload, admin, { ttlSeconds, urgent: true });
  return { asked: fresh.length, people: result.people, devices: result.sent };
}

async function openSurvivorSnapshots() {
  try {
    const rows = (await listTournamentRows()).filter((row) => row.status === "open" && !row.is_test);
    return await Promise.all(rows.map((row) => loadSnapshot(row.id)));
  } catch (error) {
    if (error instanceof Error && (missingTables(error.message) || /non è ancora pronto/.test(error.message))) return [];
    throw error;
  }
}

/** Chi ha una squadra in una lega vera che gioca questa giornata. */
async function lineupPlayers(seasonId: string, gameweek: number) {
  const admin = createAdminSupabase();
  const leagues = await readAllRows((from, to) => admin
    .from("private_leagues")
    .select("id, start_matchday, end_matchday, is_sandbox")
    .eq("season_id", seasonId)
    .order("id")
    .range(from, to));
  if (leagues.error) throw new Error(leagues.error.message);
  const leagueIds = leagues.data
    .filter((row) => row.is_sandbox !== true)
    .filter((row) => Number(row.start_matchday ?? 1) <= gameweek && Number(row.end_matchday ?? 38) >= gameweek)
    .map((row) => row.id as string);
  const members = await readAllChunks(leagueIds, (ids, from, to) => admin
    .from("private_league_members")
    .select("fantasy_team_id")
    .in("private_league_id", ids)
    .order("private_league_id")
    .order("fantasy_team_id")
    .range(from, to));
  if (members.error) throw new Error(members.error.message);
  const teams = await readAllChunks([...new Set(members.data.map((row) => row.fantasy_team_id as string))], (ids, from, to) => admin
    .from("fantasy_teams")
    .select("id, user_id")
    .in("id", ids)
    .order("id")
    .range(from, to));
  if (teams.error) throw new Error(teams.error.message);
  return [...new Set(teams.data.flatMap((row) => (row.user_id ? [row.user_id as string] : [])))];
}

async function runStartNotice(now: number) {
  // Fuori dal giorno della prova non si legge niente.
  if (romeParts(now - START_NOTICE_WINDOW).date > START_NOTICE_DATE || romeParts(now).date < START_NOTICE_DATE) return;
  const admin = createAdminSupabase();
  const weeks = await admin
    .from("gameweeks")
    .select("id, number, season_id, deadline_at")
    .gte("deadline_at", new Date(now - START_NOTICE_WINDOW).toISOString())
    .lte("deadline_at", new Date(now).toISOString())
    .order("number");
  if (weeks.error) throw new Error(weeks.error.message);
  for (const week of weeks.data ?? []) {
    if (!startNoticeDue(new Date(week.deadline_at as string).getTime(), now)) continue;
    const players = await lineupPlayers(week.season_id as string, Number(week.number));
    const survivors = (await openSurvivorSnapshots())
      .filter((snapshot) => snapshot.tournament.seasonId === week.season_id && snapshot.tournament.competition !== "premier")
      .flatMap(survivorInGame);
    // Senza leghe vere questa non è la giornata che si sta giocando.
    if (players.length === 0 && survivors.length === 0) continue;
    const total = { asked: 0, people: 0, devices: 0 };
    for (const group of startNoticeGroups(Number(week.number), players, survivors)) {
      // La stessa chiave per tutti i gruppi: una sola «Giornata iniziata» a testa.
      const result = await sendOnce(`start-notice:${START_NOTICE_DATE}`, group.userIds, group.payload, START_NOTICE_WINDOW / 1000);
      if (!result) continue;
      total.asked += result.asked;
      total.people += result.people;
      total.devices += result.devices;
    }
    if (total.asked > 0) await record(`Prova «Giornata ${week.number} iniziata»`, total);
  }
}

async function runSurvivorReminder(now: number) {
  for (const snapshot of await openSurvivorSnapshots()) {
    const competition = snapshot.tournament.competition ?? "serie-a";
    const name = COMPETITIONS[competition].name;
    const settings = await readSurvivorAlerts(competition);
    if (!settings.enabled) continue;
    const missing = survivorMissing(snapshot, now);
    if (!missing) continue;
    const { turn } = missing;
    const ttl = (turn.deadlineAt - now) / 1000;
    const lastDue = settings.lastCall && alertWindowOpen(now, turn.deadlineAt, LAST_CALL_MINUTES);
    // Se l'ultima chiamata è già in finestra (sveglia persa, o anticipo corto) parte solo lei: niente due avvisi di fila.
    if (lastDue) {
      const result = await sendOnce(`survivor-last-call:${turn.id}`, missing.userIds, survivorReminderText(turn.deadlineAt, now, competition, settings, true), ttl);
      if (result) await record(`Ultima chiamata ${name}, turno ${turn.number}`, result);
      continue;
    }
    if (!alertWindowOpen(now, turn.deadlineAt, settings.leadMinutes)) continue;
    const result = await sendOnce(`survivor-reminder:${turn.id}`, missing.userIds, survivorReminderText(turn.deadlineAt, now, competition, settings), ttl);
    if (result) await record(`Promemoria ${name}, turno ${turn.number}`, result);
  }
}

function record(what: string, total: { asked: number; people: number; devices: number }) {
  return writeSyncLog({
    jobType: "reminders",
    triggerSource: "cron",
    status: "success",
    recordsWritten: total.asked,
    message: `${what}. Da avvisare: ${total.asked}. Persone raggiunte: ${total.people}, dispositivi: ${total.devices}.`,
  });
}

/** Per la sveglia: i due avvisi sono indipendenti e un errore non ferma il resto. */
export async function runMatchdayNoticesSafely(now = Date.now()) {
  // Le chiavi «già inviato» si segnano prima di inviare: con l'invio finto il sito li salterebbe.
  if (!realNotificationsAllowed()) {
    logSkippedJob("Avvisi di giornata");
    return;
  }
  await runSurvivorReminder(now).catch((error: unknown) => reportError("Survivor: promemoria della scelta", error));
  await runStartNotice(now).catch((error: unknown) => reportError("Avviso di giornata iniziata", error));
}
