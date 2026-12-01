// Area superadmin, sezione «Leghe»: regole pure, usate sia dal server sia dal browser.

import { pickCurrentWeek } from "@/lib/admin-matchday";

export { pickCurrentWeek };

const DAY = 24 * 60 * 60 * 1000;

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

export function leagueWhen(value: string) {
  return WHEN.format(new Date(value));
}

const PAST = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

/** Nello storico, dove si va indietro di mesi, serve il mese. */
export function leaguePast(value: string) {
  return PAST.format(new Date(value));
}

export type LeagueWeek = { id: string; number: number; status: string; deadlineAt: string };

export function weekScored(status: string) {
  return status === "scored" || status === "final";
}

/** Dopo la chiusura chi manca non può più consegnare. */
export function weekClosed(week: LeagueWeek, now: number) {
  return week.status === "locked" || weekScored(week.status) || new Date(week.deadlineAt).getTime() <= now;
}

/** Le formazioni mancanti contano solo nell'ultimo giorno e a giornata chiusa: prima è normale. */
export function lineupsDue(week: LeagueWeek, now: number) {
  return weekClosed(week, now) || new Date(week.deadlineAt).getTime() - now <= DAY;
}

const teamsCount = (count: number) => `${count} ${count === 1 ? "squadra" : "squadre"}`;

export type DirectoryLeague = {
  id: string;
  name: string;
  joinCode: string;
  ownerName: string;
  sandbox: boolean;
  teams: number;
  /** Formazioni consegnate dai giocatori nella giornata corrente. */
  filed: number;
  from: number;
  to: number;
};

export type LeagueStatus = { tone: "ok" | "warn" | "bad" | "muted"; label: string; attention: boolean };

const status = (tone: LeagueStatus["tone"], label: string, attention = false): LeagueStatus => ({ tone, label, attention });

/** L'etichetta di una lega nell'elenco: dice subito se c'è qualcosa da guardare. */
export function leagueStatus(league: DirectoryLeague, week: LeagueWeek | null, now: number): LeagueStatus {
  if (league.sandbox) return status("muted", "Prova");
  if (league.teams === 0) return status("warn", "Nessuna squadra", true);
  if (week && week.number < league.from) return status("muted", `Parte dalla G${league.from}`);
  if (week && week.number > league.to) return status("muted", "Conclusa");
  const missing = Math.max(0, league.teams - league.filed);
  if (week && !weekScored(week.status) && missing > 0 && lineupsDue(week, now)) {
    return status(weekClosed(week, now) ? "warn" : "bad", `${missing} senza formazione`, true);
  }
  return status("ok", "In regola");
}

export type LeagueAdvice = { tone: "ok" | "calm" | "warn" | "bad"; title: string; text: string };

/** Il riquadro in cima alla scheda di una lega: cosa non va, se qualcosa non va. */
export function leagueAdvice(input: { teams: number; filed: number; from: number; to: number; week: LeagueWeek | null; now: number }): LeagueAdvice {
  const { teams, filed, from, to, week, now } = input;
  const advice = (tone: LeagueAdvice["tone"], title: string, text: string): LeagueAdvice => ({ tone, title, text });
  if (teams === 0) return advice("warn", "Nessuna squadra", "La lega è vuota.");
  if (!week) return advice("calm", "Non devi fare niente", "Non ci sono giornate in calendario.");
  if (week.number < from) return advice("calm", `La lega parte dalla giornata ${from}`, "Fino ad allora non devi fare niente.");
  if (week.number > to) return advice("ok", "Lega conclusa", `Si è giocata fino alla giornata ${to}.`);
  if (weekScored(week.status)) return advice("ok", "Tutto in regola", `La giornata ${week.number} è calcolata.`);
  const missing = Math.max(0, teams - filed);
  if (missing === 0) return advice("ok", "Tutto in regola", `Tutte le formazioni della giornata ${week.number} sono arrivate.`);
  const title = `${teamsCount(missing)} senza formazione`;
  if (weekClosed(week, now)) {
    return advice("warn", title, `La giornata ${week.number} è chiusa: puoi inserirla tu toccando la squadra, altrimenti vale la regola della lega.`);
  }
  if (lineupsDue(week, now)) return advice("bad", title, `La giornata ${week.number} chiude ${leagueWhen(week.deadlineAt)}: conviene avvisare chi manca.`);
  return advice("calm", "Non devi fare niente", `${filed} formazioni su ${teams} per la giornata ${week.number}. Chiude ${leagueWhen(week.deadlineAt)}.`);
}

export type LeagueTeam = {
  id: string;
  name: string;
  userId: string;
  person: string;
  /** La formazione della giornata corrente: del giocatore, d'ufficio o assente. */
  origin: "user" | "office" | null;
  savedAt: string | null;
};

export type TeamPill = { tone: "ok" | "warn" | "bad" | "muted"; label: string; missing: boolean };

export function teamPill(team: Pick<LeagueTeam, "origin" | "savedAt">, week: LeagueWeek | null, now: number): TeamPill {
  if (team.origin === "user") return { tone: "ok", label: team.savedAt ? leagueWhen(team.savedAt) : "Consegnata", missing: false };
  if (team.origin === "office") return { tone: "warn", label: "D'ufficio", missing: true };
  if (!week) return { tone: "muted", label: "—", missing: false };
  return lineupsDue(week, now)
    ? { tone: "bad", label: "Manca", missing: true }
    : { tone: "muted", label: "Da inviare", missing: true };
}

const plain = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** La ricerca che si può fare subito, senza chiedere al server: nome, codice e admin. */
export function leagueMatches(league: Pick<DirectoryLeague, "name" | "joinCode" | "ownerName">, query: string) {
  const wanted = plain(query.trim());
  return !wanted || [league.name, league.joinCode, league.ownerName].some((value) => plain(value).includes(wanted));
}

// --- Interventi fatti su una lega, dal registro delle azioni.

export const LEAGUE_ACTIONS = {
  grant: "league.admin_grant",
  revoke: "league.admin_revoke",
  code: "league.code",
  expel: "league.expel",
  points: "league.points",
  lineup: "league.lineup",
  rules: "league.rules",
  undo: "league.undo",
} as const;

export type InterventionDetail = {
  userId?: string;
  name?: string;
  from?: string;
  to?: string;
  fantasyTeamId?: string;
  teamName?: string;
  wasAdmin?: boolean;
  /** Solo in un annullamento: l'intervento annullato. */
  of?: string;
  matchday?: number;
  gameweekId?: string;
  adjustmentId?: string;
  points?: number;
  reason?: string;
  /** La formazione com'era prima (assente = non c'era) e la firma di quella inserita. */
  before?: LineupSnapshot | null;
  after?: string;
};

export type LineupSlot = { playerId: string; captain: boolean; vice: boolean; starter: boolean; order: number };

export type LineupSnapshot = { origin: "user" | "office"; status: string; savedAt: string | null; slots: LineupSlot[] };

export type LineupPick = { playerIds: string[]; benchIds: string[]; captainId: string | null; viceId: string | null };

/** Due formazioni uguali hanno la stessa firma: serve a capire se qualcuno l'ha cambiata dopo. */
export function lineupSignature(pick: LineupPick) {
  return [[...pick.playerIds].sort().join(","), pick.benchIds.join(","), pick.captainId ?? "", pick.viceId ?? ""].join("|");
}

export function pickOfSlots(slots: readonly LineupSlot[]): LineupPick {
  const ordered = [...slots].sort((left, right) => left.order - right.order);
  return {
    playerIds: ordered.filter((slot) => slot.starter).map((slot) => slot.playerId),
    benchIds: ordered.filter((slot) => !slot.starter).map((slot) => slot.playerId),
    captainId: ordered.find((slot) => slot.captain)?.playerId ?? null,
    viceId: ordered.find((slot) => slot.vice)?.playerId ?? null,
  };
}

/** Si inserisce una formazione dopo la chiusura (prima ci pensa il giocatore) e finché la giornata non è definitiva. */
export function lineupWeeks(weeks: readonly LeagueWeek[], now: number) {
  return weeks.filter((week) => week.status !== "final" && weekClosed(week, now)).reverse();
}

/** Si corregge solo un punteggio già calcolato, anche definitivo. Dalla giornata più recente. */
export function correctionWeeks(weeks: readonly LeagueWeek[]) {
  return weeks.filter((week) => weekScored(week.status)).reverse();
}

export function signedPoints(value: number) {
  const text = Math.abs(value).toLocaleString("it-IT", { maximumFractionDigits: 2 });
  if (text === "0") return text;
  return value > 0 ? `+${text}` : `−${text}`;
}

export type InterventionRow = { id: string; action: string; createdAt: string; adminName: string; detail: InterventionDetail };

export type Intervention = InterventionRow & { label: string; undone: boolean; undoable: boolean };

export type LeagueState = {
  joinCode: string;
  delegateIds: string[];
  memberTeamIds: string[];
  memberUserIds: string[];
  adjustmentIds: string[];
  /** Firma delle formazioni inserite dall'admin ancora modificabili (chiave `squadra:giornata`). */
  lineups: Record<string, string>;
};

/** Si può annullare solo se le cose stanno ancora come le ha lasciate quell'intervento. */
export function canUndo(row: Pick<InterventionRow, "action" | "detail">, state: LeagueState) {
  const { action, detail } = row;
  if (action === LEAGUE_ACTIONS.grant) return Boolean(detail.userId && state.delegateIds.includes(detail.userId));
  if (action === LEAGUE_ACTIONS.revoke) {
    return Boolean(detail.userId && !state.delegateIds.includes(detail.userId) && state.memberUserIds.includes(detail.userId));
  }
  if (action === LEAGUE_ACTIONS.code) return Boolean(detail.from && detail.to === state.joinCode);
  if (action === LEAGUE_ACTIONS.points) return Boolean(detail.adjustmentId && state.adjustmentIds.includes(detail.adjustmentId));
  if (action === LEAGUE_ACTIONS.lineup) {
    return Boolean(detail.after && state.lineups[`${detail.fantasyTeamId}:${detail.gameweekId}`] === detail.after);
  }
  if (action === LEAGUE_ACTIONS.expel) {
    return Boolean(detail.fantasyTeamId && !state.memberTeamIds.includes(detail.fantasyTeamId)
      && !(detail.userId && state.memberUserIds.includes(detail.userId)));
  }
  return false;
}

export function interventionLabel(row: Pick<InterventionRow, "action" | "detail">) {
  const { action, detail } = row;
  const who = detail.name || "un partecipante";
  if (action === LEAGUE_ACTIONS.grant) return `${who}: nomina ad admin`;
  if (action === LEAGUE_ACTIONS.revoke) return `${who}: tolto dagli admin`;
  if (action === LEAGUE_ACTIONS.code) return detail.from && detail.to ? `Codice invito: ${detail.from} → ${detail.to}` : "Codice invito cambiato";
  if (action === LEAGUE_ACTIONS.expel) return `Squadra tolta: ${detail.teamName || "senza nome"}`;
  if (action === LEAGUE_ACTIONS.points) {
    return `${detail.teamName || "Squadra"}: ${signedPoints(detail.points ?? 0)} punti, G${detail.matchday ?? "?"}${detail.reason ? ` · ${detail.reason}` : ""}`;
  }
  if (action === LEAGUE_ACTIONS.lineup) return `Formazione inserita: ${detail.teamName || "squadra"}, G${detail.matchday ?? "?"}`;
  if (action === LEAGUE_ACTIONS.rules) return "Regole della lega cambiate";
  return "Altro intervento";
}

/** Gli annullamenti non hanno una riga loro: segnano come annullato l'intervento di partenza. */
export function interventionList(rows: InterventionRow[], state: LeagueState): Intervention[] {
  const undone = new Set(rows.filter((row) => row.action === LEAGUE_ACTIONS.undo && row.detail.of).map((row) => row.detail.of as string));
  return rows
    .filter((row) => row.action !== LEAGUE_ACTIONS.undo)
    .map((row) => ({
      ...row,
      label: interventionLabel(row),
      undone: undone.has(row.id),
      undoable: !undone.has(row.id) && canUndo(row, state),
    }));
}

export type LeagueAction =
  | { type: "grant"; userId: string }
  | { type: "revoke"; userId: string }
  | { type: "code" }
  | { type: "expel"; fantasyTeamId: string }
  | { type: "points"; fantasyTeamId: string; gameweekId: string; points: number; reason: string }
  | ({ type: "lineup"; fantasyTeamId: string; gameweekId: string } & LineupPick)
  | { type: "undo"; entryId: string };

/** Quello che serve per comporre la formazione di una squadra in una giornata. */
export type LineupDraft = {
  gameweekId: string;
  matchday: number;
  roster: { id: string; name: string; role: "GK" | "DEF" | "MID" | "FWD"; club: string }[];
  pick: LineupPick;
  /** Da dove arriva la formazione di partenza. */
  source: "saved" | "office" | "previous" | "auto";
  sourceMatchday: number | null;
};

export type LeaguePageData = {
  id: string;
  name: string;
  joinCode: string;
  sandbox: boolean;
  format: string;
  from: number;
  to: number;
  enrollment: "open" | "closed";
  visibility: "public" | "private";
  maxMembers: number | null;
  owner: { userId: string; name: string };
  delegates: { userId: string; name: string }[];
  teams: LeagueTeam[];
  /** La giornata corrente del campionato. */
  week: LeagueWeek | null;
  /** Le giornate della lega, per i punteggi. */
  weeks: LeagueWeek[];
  interventions: Intervention[];
  /** Falso se il registro delle azioni non si legge: gli interventi funzionano, ma non si vedono. */
  historyReady: boolean;
};
