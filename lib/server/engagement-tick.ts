import { awardBadges, bonusAlerts, bonusWeight, heavyMalus, isBonusEvent, pitchEvents, type BonusAlert } from "@/lib/engagement/live-board";
import type { PlayerStat } from "@/lib/engine/calculator";
import { logSkippedJob, realNotificationsAllowed } from "@/lib/outbound";
import { awaitsStart, inLeagueRange } from "@/lib/league-rules";
import { readLeagueSettings } from "@/lib/server/league-settings";
import { writeLeagueFeed } from "@/lib/server/league-feed";
import { previewProvisional } from "@/lib/server/live-score";
import { isSettledGameweek } from "@/lib/server/match-window";
import { claimNotices, readReminderSettings, reminderKey } from "@/lib/server/lineup-reminder";
import { leagueTeamIds } from "@/lib/server/league-members";
import { inChunks, readAllChunks, readAllRows } from "@/lib/server/read-all";
import { sendPushToUsers } from "@/lib/server/web-push";
import { reportError } from "@/lib/server/error-report";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { DEFAULT_NOTIFICATION_TEXTS, type NotificationText } from "@/lib/notification-templates";

type Template = NotificationText;

const DEFAULT_TEMPLATES: Record<string, Template> = { ...DEFAULT_NOTIFICATION_TEXTS };

function missingSchema(message: string) {
  return /schema cache|could not find|relation|does not exist/i.test(message);
}

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

async function templates() {
  const admin = createAdminSupabase();
  const rows = await admin.from("notification_templates").select("kind, title, body, enabled");
  if (rows.error) return DEFAULT_TEMPLATES;
  const map = { ...DEFAULT_TEMPLATES };
  for (const row of rows.data ?? []) {
    map[row.kind as string] = {
      title: row.title as string,
      body: row.body as string,
      enabled: Boolean(row.enabled),
    };
  }
  return map;
}

export async function runEngagementTick(now = new Date()) {
  // Gli avvisi segnano «già inviato» nel database: con l'invio finto non si toccano.
  if (!realNotificationsAllowed()) {
    logSkippedJob("Avvisi di giornata");
    return { sent: 0, badges: await awardLatestBadges() };
  }
  const texts = await templates();
  // L'ultimo avviso a 30 minuti fa da riserva al promemoria formazioni e segue il suo interruttore
  // (Admin › Notifiche). Senza le colonne del promemoria vale il vecchio interruttore del testo.
  const reminder = await readReminderSettings().catch(() => null);
  const deadlineText = reminder?.ready ? { ...texts.deadline, enabled: reminder.enabled } : texts.deadline;
  const deadline = await warnDeadlines(now, deadlineText);
  const badges = await awardLatestBadges();
  return { sent: deadline, badges };
}

async function warnDeadlines(now: Date, template: Template) {
  if (!template.enabled) return 0;
  const admin = createAdminSupabase();
  const until = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
  const weeks = await admin
    .from("gameweeks")
    .select("id, number, season_id, deadline_at")
    .eq("status", "open")
    .gt("deadline_at", now.toISOString())
    .lte("deadline_at", until);
  if (weeks.error) return 0;
  let sent = 0;
  for (const week of weeks.data ?? []) {
    const teams = await readAllRows((from, to) => admin
      .from("fantasy_teams")
      .select("id, user_id")
      .eq("season_id", week.season_id as string)
      .order("id")
      .range(from, to));
    if (teams.error || teams.data.length === 0) continue;
    const filed = await readAllRows((from, to) => admin
      .from("lineups")
      .select("fantasy_team_id")
      .eq("gameweek_id", week.id as string)
      .order("id")
      .range(from, to));
    if (filed.error) continue;
    const ready = new Set(filed.data.map((row) => row.fantasy_team_id as string));
    const pending = teams.data.filter((row) => !ready.has(row.id as string));
    // Stessa chiave del promemoria automatico: una sola notifica per squadra e giornata.
    const claimed = await claimNotices(admin, pending.map((team) => reminderKey(week.id as string, team.id as string)));
    const userIds = pending
      .filter((team) => claimed.has(reminderKey(week.id as string, team.id as string)))
      .map((team) => team.user_id as string);
    if (userIds.length === 0) continue;
    const result = await sendPushToUsers([...new Set(userIds)], {
      title: fill(template.title, { matchday: String(week.number) }),
      body: fill(template.body, { matchday: String(week.number) }),
      url: "/leghe",
    });
    sent += result.sent;
  }
  return sent;
}

/** Oltre questo tempo il telefono non riceve più un avviso di partita: non è più una notizia. */
const MATCH_ALERT_TTL_SECONDS = 3 * 60 * 60;

type Sender = typeof sendPushToUsers;

/** La giornata in corso vista da tutte le squadre: formazioni (anche d'ufficio) e voti appena salvati. */
async function readLiveWeek(gameweekId: string, number: number, seasonId: string, now: Date) {
  const admin = createAdminSupabase();
  const teams = await readAllRows((from, to) => admin
    .from("fantasy_teams")
    .select("id, user_id")
    .eq("season_id", seasonId)
    .order("id")
    .range(from, to));
  if (teams.error) throw new Error(teams.error.message);
  const lineups: Awaited<ReturnType<typeof previewProvisional>>["lineups"] = [];
  const stats = new Map<string, PlayerStat>();
  for (const ids of inChunks(teams.data.map((row) => row.id as string), 1000)) {
    const preview = await previewProvisional(gameweekId, now, ids);
    lineups.push(...preview.lineups);
    for (const [playerId, stat] of preview.stats) stats.set(playerId, stat);
  }
  return {
    gameweekId,
    number,
    lineups,
    stats,
    users: new Map(teams.data.map((row) => [row.id as string, row.user_id as string])),
  };
}

type LiveWeek = Awaited<ReturnType<typeof readLiveWeek>>;

/**
 * Gli avvisi sui bonus, appena una lettura salva i voti durante il turno.
 * `refs` sono i calciatori delle partite appena giocate: i bonus delle altre non si mandano in ritardo.
 */
export async function sendMatchAlerts(gameweekId: string, refs: string[], options: { now?: Date; send?: Sender } = {}) {
  if (refs.length === 0) return 0;
  // Gli avvisi segnano «già inviato» nel database: con l'invio finto non si toccano.
  if (!realNotificationsAllowed()) {
    logSkippedJob("Avvisi di partita");
    return 0;
  }
  const texts = await templates();
  if (!texts.bonus.enabled) return 0;
  const admin = createAdminSupabase();
  const week = await admin.from("gameweeks").select("number, status, season_id").eq("id", gameweekId).maybeSingle();
  if (week.error) throw new Error(week.error.message);
  if (!week.data || isSettledGameweek(String(week.data.status))) return 0;
  const live = await readLiveWeek(gameweekId, Number(week.data.number), week.data.season_id as string, options.now ?? new Date());
  return notifyBonuses(live, [...new Set(refs)], texts.bonus, options.send ?? sendPushToUsers);
}

async function notifyBonuses(live: LiveWeek, refs: string[], template: Template, send: Sender) {
  const admin = createAdminSupabase();
  const people = await readAllChunks(refs, (ids, from, to) => admin.from("players").select("id, full_name").in("external_ref", ids).order("id").range(from, to));
  if (people.error) throw new Error(people.error.message);
  const playerName = new Map(people.data.map((row) => [row.id as string, row.full_name as string]));
  const found = live.lineups.flatMap((lineup) => {
    const userId = live.users.get(lineup.fantasyTeamId);
    if (!userId) return [];
    const rows = lineup.slots.flatMap((slot) => {
      const name = playerName.get(slot.playerId);
      const stat = live.stats.get(slot.playerId);
      if (slot.benchOrder != null || name === undefined || !stat) return [];
      return [{ playerId: slot.playerId, playerName: name, teamName: "", stat }];
    });
    return [{ userId, events: pitchEvents(rows).filter((event) => isBonusEvent(event.label)) }];
  });
  const alerts = bonusAlerts(live.gameweekId, found);
  const claimed = await claimNotices(admin, alerts.flatMap((alert) => alert.keys));
  // Stesso calciatore e stessi bonus: un solo invio per tutte le persone interessate.
  const groups = new Map<string, BonusAlert[]>();
  for (const alert of alerts) {
    // Basta un bonus nuovo: il messaggio riporta tutto quello che il calciatore ha fatto.
    if (!alert.keys.some((key) => claimed.has(key))) continue;
    const name = `${alert.playerId}:${alert.label}`;
    const group = groups.get(name);
    if (group) group.push(alert);
    else groups.set(name, [alert]);
  }
  let sent = 0;
  for (const group of groups.values()) {
    const values = { player: group[0].playerName, event: group[0].label, matchday: String(live.number) };
    const result = await send(group.map((alert) => alert.userId), {
      title: fill(template.title, values),
      body: fill(template.body, values),
      url: "/leghe",
    }, undefined, { ttlSeconds: MATCH_ALERT_TTL_SECONDS });
    sent += result.sent;
  }
  return sent;
}

async function awardLatestBadges() {
  const admin = createAdminSupabase();
  const weeks = await admin
    .from("gameweeks")
    .select("id, season_id")
    .in("status", ["scored", "final"])
    .order("number", { ascending: false })
    .limit(8);
  if (weeks.error) return 0;
  let awarded = 0;
  const seen = new Set<string>();
  for (const week of weeks.data ?? []) {
    const seasonId = week.season_id as string;
    if (seen.has(seasonId)) continue;
    seen.add(seasonId);
    awarded += await awardWeekBadges(week.id as string);
  }
  return awarded;
}

/**
 * I premi di una giornata calcolata, lega per lega: ognuna premia solo le sue squadre.
 * Chi li ha già non li riceve di nuovo; una lega che non riesce non ferma le altre.
 */
export async function awardWeekBadges(gameweekId: string) {
  const admin = createAdminSupabase();
  const week = await admin.from("gameweeks").select("number, status, season_id").eq("id", gameweekId).maybeSingle();
  if (week.error) throw new Error(week.error.message);
  if (!week.data || !isSettledGameweek(String(week.data.status))) return 0;
  const seasonId = week.data.season_id as string;
  const leagues = await readAllRows((from, to) => admin.from("private_leagues").select("id").eq("season_id", seasonId).order("id").range(from, to));
  if (leagues.error) throw new Error(leagues.error.message);
  const stats = await readWeekStats(gameweekId);
  let awarded = 0;
  for (const league of leagues.data) {
    try {
      const existing = await admin
        .from("league_badges")
        .select("id")
        .eq("league_id", league.id as string)
        .eq("gameweek_id", gameweekId)
        .limit(1);
      if (existing.error) throw new Error(existing.error.message);
      if ((existing.data ?? []).length > 0) continue;
      awarded += await awardLeagueWeek(league.id as string, gameweekId, Number(week.data.number), stats);
    } catch (error) {
      await reportError("Premi di giornata di una lega", error);
    }
  }
  return awarded;
}

/** I voti ufficiali della giornata: gli stessi per tutte le leghe, si leggono una volta sola. */
async function readWeekStats(gameweekId: string) {
  const admin = createAdminSupabase();
  const stats = await readAllRows((from, to) => admin
    .from("player_gameweek_stats")
    .select("player_id, voto, goals, assists, yellow_cards, red_cards, penalties_scored, penalties_missed, penalties_saved, own_goals")
    .eq("gameweek_id", gameweekId)
    .order("id")
    .range(from, to));
  if (stats.error) throw new Error(stats.error.message);
  return new Map(stats.data.map((row) => [row.player_id as string, {
    playerId: row.player_id as string,
    role: "MID" as const,
    voto: row.voto == null ? null : Number(row.voto),
    goals: Number(row.goals ?? 0),
    assists: Number(row.assists ?? 0),
    yellowCards: Number(row.yellow_cards ?? 0),
    redCards: Number(row.red_cards ?? 0),
    penaltiesScored: Number(row.penalties_scored ?? 0),
    penaltiesMissed: Number(row.penalties_missed ?? 0),
    penaltiesSaved: Number(row.penalties_saved ?? 0),
    ownGoals: Number(row.own_goals ?? 0),
  }]));
}

async function awardLeagueWeek(
  leagueId: string,
  gameweekId: string,
  gameweekNumber: number,
  statOf: Awaited<ReturnType<typeof readWeekStats>>,
) {
  const admin = createAdminSupabase();
  // Niente premi per giornate fuori dalla lega.
  const settings = await readLeagueSettings(admin, leagueId);
  if (!inLeagueRange(settings.range, gameweekNumber) || awaitsStart(settings.rules)) return 0;
  const teamIds = await leagueTeamIds(admin, leagueId);
  if (teamIds.length === 0) return 0;
  const teams = await readAllChunks(teamIds, (ids, from, to) => admin.from("fantasy_teams").select("id, name").in("id", ids).order("id").range(from, to));
  if (teams.error) throw new Error(teams.error.message);
  const teamName = new Map(teams.data.map((row) => [row.id as string, row.name as string]));
  const lineups = await readAllChunks(teamIds, (ids, from, to) => admin
    .from("lineups")
    .select("id, fantasy_team_id")
    .eq("gameweek_id", gameweekId)
    .in("fantasy_team_id", ids)
    .order("id")
    .range(from, to));
  if (lineups.error) throw new Error(lineups.error.message);
  if (lineups.data.length === 0) return 0;
  const lineupIds = lineups.data.map((row) => row.id as string);
  const slots = await readAllChunks(lineupIds, (ids, from, to) => admin
    .from("lineup_slots")
    .select("lineup_id, player_id, is_starter")
    .in("lineup_id", ids)
    .order("lineup_id")
    .order("player_id")
    .range(from, to));
  if (slots.error) throw new Error(slots.error.message);
  const slotsByLineup = new Map<string, { playerId: string; starter: boolean }[]>();
  for (const slot of slots.data) {
    const list = slotsByLineup.get(slot.lineup_id as string) ?? [];
    list.push({ playerId: slot.player_id as string, starter: slot.is_starter !== false });
    slotsByLineup.set(slot.lineup_id as string, list);
  }
  const rows = lineups.data.map((lineup) => {
    const picked = slotsByLineup.get(lineup.id as string) ?? [];
    let benchBonus = 0;
    let bonus = 0;
    let heavy = 0;
    for (const slot of picked) {
      const stat = statOf.get(slot.playerId);
      if (!stat || stat.voto == null) continue;
      if (slot.starter) {
        bonus += bonusWeight(stat);
        heavy += heavyMalus(stat);
      } else {
        benchBonus += bonusWeight(stat);
      }
    }
    return {
      teamId: lineup.fantasy_team_id as string,
      teamName: teamName.get(lineup.fantasy_team_id as string) ?? "Squadra",
      benchBonus,
      bonus,
      heavy,
    };
  });
  const awards = awardBadges(rows);
  if (awards.length === 0) return 0;
  const saved = await admin.from("league_badges").upsert(awards.map((award) => ({
    league_id: leagueId,
    gameweek_id: gameweekId,
    fantasy_team_id: award.teamId,
    kind: award.kind,
    title: award.title,
    detail: award.detail,
  })), { onConflict: "league_id,gameweek_id,kind" });
  if (saved.error) throw new Error(saved.error.message);
  const bars = rows
    .map((row) => ({ name: row.teamName, points: row.bonus }))
    .sort((left, right) => right.points - left.points);
  await writeLeagueFeed({
    leagueId,
    gameweekId,
    kind: "risultati",
    body: `Giornata ${gameweekNumber} chiusa. In bacheca ci sono le pagelle della settimana.`,
    payload: { bars },
  });
  for (const award of awards) {
    await writeLeagueFeed({
      leagueId,
      gameweekId,
      kind: "badge",
      body: `${award.title}: ${award.detail}`,
      payload: { kind: award.kind },
    });
  }
  return awards.length;
}

export async function rebuildWeekBoard(gameweekId: string) {
  const admin = createAdminSupabase();
  const week = await admin.from("gameweeks").select("id, number, season_id").eq("id", gameweekId).maybeSingle();
  if (week.error || !week.data) return 0;
  const clearedBadges = await admin.from("league_badges").delete().eq("gameweek_id", gameweekId);
  if (clearedBadges.error && !/league_badges|schema cache|could not find/i.test(clearedBadges.error.message)) {
    throw new Error(clearedBadges.error.message);
  }
  const clearedFeed = await admin
    .from("league_feed")
    .delete()
    .eq("gameweek_id", gameweekId)
    .in("kind", ["risultati", "badge", "ribaltone"]);
  if (clearedFeed.error && !/league_feed|schema cache|could not find/i.test(clearedFeed.error.message)) {
    throw new Error(clearedFeed.error.message);
  }
  const seasonId = week.data.season_id as string;
  const leagues = await readAllRows((from, to) => admin.from("private_leagues").select("id").eq("season_id", seasonId).order("id").range(from, to));
  if (leagues.error) return 0;
  const stats = await readWeekStats(gameweekId);
  let rebuilt = 0;
  for (const league of leagues.data) {
    rebuilt += await awardLeagueWeek(league.id as string, gameweekId, Number(week.data.number), stats);
  }
  return rebuilt;
}
