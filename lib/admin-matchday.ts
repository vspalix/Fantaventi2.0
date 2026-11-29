// La pagina «Giornata» dell'area admin: giornata da mostrare, stato delle partite e nomi degli stati.
// Solo calcoli: nessun database e nessuna rete.
import { romeParts, romeTime } from "@/lib/server/vote-schedule";

const HOUR = 60 * 60 * 1000;
/** Quanto dura una partita, intervallo compreso. */
export const MATCH_LENGTH = 2 * HOUR;

/** La giornata di cui occuparsi: la prima dopo l'ultima calcolata o chiusa. */
export function pickCurrentWeek<T extends { number: number; status: string }>(weeks: T[]): T | null {
  const lastClosed = weeks.reduce((max, week) => (
    week.status === "scored" || week.status === "final" ? Math.max(max, Number(week.number)) : max
  ), 0);
  return weeks.find((week) => Number(week.number) > lastClosed) ?? weeks.at(-1) ?? null;
}

const WEEK_STATUS: Record<string, string> = {
  scheduled: "Programmata",
  open: "Formazioni aperte",
  locked: "In corso",
  scored: "Calcolata",
  final: "Chiusa",
};

/** Dopo la scadenza una giornata ancora «aperta» è in corso. */
export function weekStatusLabel(status: string, deadlinePassed: boolean) {
  if ((status === "open" || status === "scheduled") && deadlinePassed) return "In corso";
  return WEEK_STATUS[status] ?? status;
}

export type MatchHold = "none" | "postponed" | "suspended";

export type MatchState = "postponed" | "suspended" | "finished" | "played" | "live" | "upcoming";

/**
 * Le partite si segnano «finite» solo con la lettura ufficiale del mattino dopo il turno:
 * prima di allora «giocata» e «in corso» si capiscono dall'orario.
 */
export function matchState(match: { status: string; kickoffAt: string; hold: MatchHold }, now: number): MatchState {
  if (match.hold !== "none") return match.hold;
  if (match.status === "finished") return "finished";
  const elapsed = now - new Date(match.kickoffAt).getTime();
  if (elapsed >= MATCH_LENGTH) return "played";
  return elapsed >= 0 ? "live" : "upcoming";
}

/** Sotto questo numero di voti per squadra la partita non è completa (come per la lettura automatica). */
const MIN_TEAM_VOTES = 11;

export type VoteState = "official" | "partial" | "provisional" | "none";

export type VoteCounts = { homeVotes: number; awayVotes: number; homeProvisional: number; awayProvisional: number };

/** A che punto sono i voti di una partita. Solo quelli ufficiali contano per il calcolo. */
export function voteState(counts: VoteCounts | null | undefined): VoteState {
  if (!counts) return "none";
  if (counts.homeVotes >= MIN_TEAM_VOTES && counts.awayVotes >= MIN_TEAM_VOTES) return "official";
  if (counts.homeVotes + counts.awayVotes > 0) return "partial";
  return counts.homeProvisional + counts.awayProvisional > 0 ? "provisional" : "none";
}

export type MatchBadge = { tone: "ok" | "warn" | "live" | "muted"; label: string };

/** L'unica etichetta di una partita: prima il rinvio, poi i voti, poi l'orario. */
export function matchBadge(state: MatchState, votes: VoteState): MatchBadge {
  if (state === "postponed" || state === "suspended") return { tone: "warn", label: MATCH_STATE_LABEL[state] };
  if (votes === "official") return { tone: "ok", label: "Voti caricati ✓" };
  if (votes === "partial") return { tone: "warn", label: "Voti incompleti" };
  if (votes === "provisional") return { tone: "live", label: "Voti provvisori" };
  if (state === "live") return { tone: "live", label: MATCH_STATE_LABEL.live };
  if (state === "upcoming") return { tone: "muted", label: MATCH_STATE_LABEL.upcoming };
  return { tone: "muted", label: "Giocata, senza voti" };
}

export const MATCH_STATE_LABEL: Record<MatchState, string> = {
  postponed: "Rinviata",
  suspended: "Sospesa",
  finished: "Finita",
  played: "Giocata",
  live: "In corso",
  upcoming: "Da giocare",
};

/** Da quando i voti di un turno sono ufficiali: le 08:00 (di Roma) del giorno dopo l'ultima partita. */
export function officialVotesFrom(kickoffs: string[]) {
  const last = Math.max(...kickoffs.map((value) => new Date(value).getTime()));
  const [year, month, day] = romeParts(last).date.split("-").map(Number);
  return romeTime(new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10), 8);
}

/** Il calcolo parte alle 08:00 o alle 08:30: prima di due ore non è un ritardo. */
const CALCULATION_MARGIN = 2 * 3_600_000;

/** Le giornate che a quest'ora dovevano già essere calcolate. Le partite rinviate non si aspettano. */
export function overdueWeeks(
  weeks: { number: number; status: string; deadlineAt: string | null; matches: { status: string; kickoffAt: string }[] }[],
  now: number,
) {
  return weeks.filter((week) => {
    if (week.status === "scored" || week.status === "final") return false;
    const played = week.matches.filter((match) => match.status !== "postponed" && match.status !== "suspended").map((match) => match.kickoffAt);
    // Senza partite lette vale la chiusura delle formazioni.
    const times = played.length > 0 ? played : week.deadlineAt ? [week.deadlineAt] : [];
    return times.length > 0 && now > officialVotesFrom(times) + CALCULATION_MARGIN;
  }).map((week) => week.number);
}

export type NextStep = {
  tone: "ok" | "calm" | "warn" | "bad";
  title: string;
  text: string;
  action: "votes" | "calculate" | "lineups" | null;
};

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

const matchesCount = (count: number) => `${count} ${count === 1 ? "partita" : "partite"}`;

/** La prima cosa da dire a chi apre la giornata: se deve fare qualcosa e quale. */
export function nextStep(input: {
  week: { status: string; deadlineAt: string };
  matches: { status: string; kickoffAt: string; hold: MatchHold; votes: VoteState }[];
  now: number;
}): NextStep {
  const { week, matches, now } = input;
  const step = (tone: NextStep["tone"], title: string, text: string, action: NextStep["action"] = null) => ({ tone, title, text, action });
  if (matches.length === 0) return step("warn", "Nessuna partita in calendario", "Tocca «Aggiorna adesso» in fondo alla pagina.");
  const regular = matches.filter((match) => match.hold === "none");
  const held = matches.length - regular.length;
  if (week.status === "scored" || week.status === "final") {
    // Le rinviate non si aspettano: nelle leghe valgono 6 politico o S.V.
    return step("ok", "Giornata calcolata", held > 0 ? `Non devi fare niente: ${matchesCount(held)} con 6 politico o S.V.` : "Non devi fare niente.");
  }
  const deadline = new Date(week.deadlineAt);
  if (deadline.getTime() > now) {
    return step("calm", "Formazioni aperte", `Chiudono ${WHEN.format(deadline)}.`, "lineups");
  }
  if (regular.length === 0) return step("warn", "Tutte le partite sono rinviate", "Non c'è nessuna partita giocata da calcolare.");
  const toPlay = regular.filter((match) => {
    const state = matchState(match, now);
    return state === "upcoming" || state === "live";
  }).length;
  const from = officialVotesFrom(regular.map((match) => match.kickoffAt));
  const officialAt = WHEN.format(new Date(from));
  if (toPlay > 0) {
    return step(
      "calm",
      "Non devi fare niente",
      `${regular.length - toPlay} partite giocate su ${regular.length}. I voti diventano ufficiali ${officialAt}.`,
    );
  }
  const missing = regular.filter((match) => match.votes !== "official").length;
  if (missing > 0 && now < from) {
    return step("calm", "Aspetta i voti ufficiali", `Arrivano ${officialAt}. Fino ad allora non devi fare niente.`);
  }
  if (missing > 0) {
    return step("bad", `Mancano i voti di ${matchesCount(missing)}`, "Recuperali adesso. Se non arrivano, carica il file dalla scheda «Voti».", "votes");
  }
  // Voti presenti ma partite ancora aperte (per esempio dopo un file): il calcolo le rifiuterebbe.
  if (regular.some((match) => match.status !== "finished")) {
    return step("warn", "Voti caricati, partite da chiudere", "Recupera i voti: segna le partite come finite.", "votes");
  }
  return step("warn", "Pronta da calcolare", "Di solito si calcola da sola. Se non succede, calcola tu.", "calculate");
}
