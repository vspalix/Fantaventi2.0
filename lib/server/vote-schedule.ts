// Quando leggere i voti. Funzioni pure: nessun database, nessuna rete.
// Due letture per i voti (a partita finita e alle 08:00 dopo l'ultima partita del turno),
// più il calendario una volta al giorno. A fine primo tempo la fonte non pubblica voti: non si legge.

export type ReadKind = "halftime" | "fulltime" | "morning" | "calendar" | "calc";
export type ReadOutcome = "pending" | "ok" | "not_ready" | "error" | "alert";

export type ReadRow = {
  key: string;
  attempt: number;
  weekId: string | null;
  kind: ReadKind;
  outcome: ReadOutcome;
  startedAt: string;
  finishedAt: string | null;
};

export type ClockMatch = {
  id: string;
  kickoffAt: string;
  status: string;
  home: string;
  away: string;
  homeClubId: string;
  awayClubId: string;
  postponed: boolean;
  holdStatus: string;
  holdKickoffAt: string | null;
};

export type ClockWeek = {
  id: string;
  number: number;
  status: string;
  seasonCode: string;
  matches: ClockMatch[];
};

export type ClockSnapshot = {
  auto: boolean;
  weeks: ClockWeek[];
  reads: ReadRow[];
};

export type ReadTask = {
  key: string;
  kind: "fulltime" | "morning" | "calendar";
  weekId: string | null;
  matchIds: string[];
  /** I momenti dei tentativi, in ordine, in millisecondi. Ci si ferma al primo riuscito. */
  tries: number[];
  /** Distanza minima tra due tentativi, se la sveglia arriva in ritardo. */
  retryGap: number;
  expires: number;
};

/** Dove si annota un tentativo in `vote_reads`. */
export type ReadSlot = { key: string; attempt: 1 | 2 };

/** `number` è il numero del tentativo, da 1. */
export type DueRead = ReadTask & { number: number; slot: ReadSlot };

export type VotePlan = {
  reads: DueRead[];
  /** Letture fallite o perse per cui l'avviso non è ancora partito. */
  alerts: ReadTask[];
  /** Giornate complete, già lette la mattina e non ancora calcolate. */
  calculations: string[];
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** La sveglia può arrivare qualche secondo prima del minuto esatto. */
const EARLY = MINUTE;
/** Un tentativo rimasto in sospeso oltre questo tempo si considera fallito. */
const STALE = 10 * MINUTE;
const LOST_ALERT = 7 * 24 * HOUR;

export const AUTO_CALC_FROM_GAMEWEEK = 12;

/**
 * Minuti dal calcio d'inizio in cui si cercano i voti finali. La partita finisce intorno ai 115 minuti
 * e la fonte pubblica di solito entro i 135, a volte verso i 150: si prova ogni quarto d'ora.
 * La sveglia esterna suona a tutti questi minuti.
 */
export const FULLTIME_MINUTES = [120, 135, 150, 165, 180];

const rome = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function romeParts(time: number) {
  const bag = Object.fromEntries(rome.formatToParts(new Date(time)).map((part) => [part.type, part.value]));
  return {
    date: `${bag.year}-${bag.month}-${bag.day}`,
    minutes: (Number(bag.hour) % 24) * 60 + Number(bag.minute),
  };
}

function nextDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/** L'istante in cui a Roma sono le ore:minuti di quel giorno, con l'ora legale corretta. */
export function romeTime(date: string, hour: number, minute = 0) {
  const [year, month, day] = date.split("-").map(Number);
  const wanted = hour * 60 + minute;
  for (const offset of [2, 1]) {
    const time = Date.UTC(year, month - 1, day, hour - offset, minute);
    const found = romeParts(time);
    if (found.date === date && found.minutes === wanted) return time;
  }
  return Date.UTC(year, month - 1, day, hour - 1, minute);
}

export function isHeld(match: ClockMatch) {
  return match.postponed || match.holdStatus === "postponed" || match.holdStatus === "suspended";
}

/**
 * Le partite da leggere. Una rinviata o sospesa non si aspetta: la lega le dà 6 politico o «S.V.»,
 * anche se poi viene recuperata.
 */
export function playableMatches(week: ClockWeek) {
  return week.matches.filter((match) => Number.isFinite(new Date(match.kickoffAt).getTime()) && !isHeld(match));
}

/** Tutte finite, tranne le rinviate: la giornata si può calcolare. */
export function allPlayedFinished(week: ClockWeek) {
  return week.matches.some((match) => match.status === "finished")
    && week.matches.every((match) => match.status === "finished" || isHeld(match));
}

function settled(week: ClockWeek) {
  return week.status === "scored" || week.status === "final";
}

export function voteTasks(week: ClockWeek): ReadTask[] {
  if (week.status === "final") return [];
  const playable = playableMatches(week);
  const slots = new Map<number, ClockMatch[]>();
  for (const match of playable) {
    if (match.status === "finished") continue;
    const kickoff = new Date(match.kickoffAt).getTime();
    slots.set(kickoff, [...(slots.get(kickoff) ?? []), match]);
  }
  const tasks: ReadTask[] = [];
  // Le partite in contemporanea condividono la stessa lettura.
  for (const [kickoff, matches] of slots) {
    const stamp = new Date(kickoff).toISOString();
    tasks.push({
      key: `ft:${week.id}:${stamp}`,
      kind: "fulltime",
      weekId: week.id,
      matchIds: matches.map((match) => match.id),
      tries: FULLTIME_MINUTES.map((minutes) => kickoff + minutes * MINUTE),
      retryGap: 12 * MINUTE,
      expires: kickoff + 24 * HOUR,
    });
  }

  const needsMorning = settled(week) ? playable.some((match) => match.status !== "finished") : playable.length > 0;
  if (needsMorning) {
    const last = Math.max(...playable.map((match) => new Date(match.kickoffAt).getTime()));
    const date = nextDate(romeParts(last).date);
    const due = romeTime(date, 8);
    tasks.push({
      key: `am:${week.id}:${date}`,
      kind: "morning",
      weekId: week.id,
      matchIds: playable.map((match) => match.id),
      tries: [due, romeTime(date, 8, 30)],
      retryGap: 25 * MINUTE,
      expires: due + 48 * HOUR,
    });
  }
  return tasks;
}

export function calendarTask(now: number): ReadTask {
  const date = romeParts(now).date;
  return {
    key: `cal:${date}`,
    kind: "calendar",
    weekId: null,
    matchIds: [],
    tries: [romeTime(date, 8), romeTime(date, 8, 30)],
    retryGap: 25 * MINUTE,
    expires: romeTime(date, 23, 59),
  };
}

/**
 * La tabella `vote_reads` accetta solo i tentativi 1 e 2 per chiave: dal terzo si continua
 * sulla stessa lettura con la chiave «~2», poi «~3».
 */
export function readSlot(key: string, number: number): ReadSlot {
  const round = Math.ceil(number / 2);
  return { key: round === 1 ? key : `${key}~${round}`, attempt: number % 2 === 1 ? 1 : 2 };
}

/** I tentativi già fatti per una lettura, dal primo all'ultimo, e l'eventuale avviso. */
export function readHistory(reads: ReadRow[], key: string) {
  const rows = reads.filter((row) => row.key === key || row.key.startsWith(`${key}~`));
  const attempts = rows.filter((row) => row.attempt > 0)
    .sort((left, right) => new Date(left.startedAt).getTime() - new Date(right.startedAt).getTime());
  return {
    attempts,
    done: attempts.some((row) => row.outcome === "ok"),
    alerted: rows.some((row) => row.attempt === 0),
  };
}

function nextTryAt(task: ReadTask, attempts: ReadRow[]) {
  const last = attempts[attempts.length - 1];
  const planned = task.tries[attempts.length];
  return last ? Math.max(planned, new Date(last.startedAt).getTime() + task.retryGap) : planned;
}

/** Il numero del tentativo da fare adesso, oppure null. Dopo l'avviso non si riprova. */
export function dueAttempt(task: ReadTask, reads: ReadRow[], now: number): number | null {
  const { attempts, done, alerted } = readHistory(reads, task.key);
  if (done || alerted || attempts.length >= task.tries.length || now > task.expires) return null;
  return now >= nextTryAt(task, attempts) - EARLY ? attempts.length + 1 : null;
}

export function needsAlert(task: ReadTask, reads: ReadRow[], now: number) {
  const { attempts, done, alerted } = readHistory(reads, task.key);
  if (done || alerted) return false;
  if (attempts.length === 0) {
    // Persa del tutto: si avvisa solo per la lettura che decide il calcolo.
    return task.kind === "morning" && now > task.expires && now < task.expires + LOST_ALERT;
  }
  const last = attempts[attempts.length - 1];
  const finished = last.outcome !== "pending" || now - new Date(last.startedAt).getTime() > STALE;
  if (!finished) return false;
  if (attempts.length >= task.tries.length) return true;
  return now > task.expires || nextTryAt(task, attempts) - EARLY > task.expires;
}

export function readyToCalculate(week: ClockWeek, reads: ReadRow[]) {
  return !settled(week)
    && week.number >= AUTO_CALC_FROM_GAMEWEEK
    && allPlayedFinished(week)
    // Un calcolo già fallito e segnalato non si ritenta da solo.
    && !reads.some((row) => row.key === `calc:${week.id}`)
    && reads.some((row) => row.weekId === week.id && row.kind === "morning" && row.outcome === "ok");
}

export function planVoteClock(snapshot: ClockSnapshot, now: number): VotePlan {
  const plan: VotePlan = { reads: [], alerts: [], calculations: [] };
  if (!snapshot.auto) return plan;
  const tasks = [calendarTask(now), ...snapshot.weeks.flatMap(voteTasks)];
  for (const task of tasks) {
    const attempt = dueAttempt(task, snapshot.reads, now);
    if (attempt) plan.reads.push({ ...task, number: attempt, slot: readSlot(task.key, attempt) });
    else if (needsAlert(task, snapshot.reads, now)) plan.alerts.push(task);
  }
  plan.calculations = snapshot.weeks.filter((week) => readyToCalculate(week, snapshot.reads)).map((week) => week.id);
  return plan;
}

export function planIsEmpty(plan: VotePlan) {
  return plan.reads.length === 0 && plan.alerts.length === 0 && plan.calculations.length === 0;
}
