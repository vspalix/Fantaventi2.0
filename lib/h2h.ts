// Il calendario degli scontri diretti. Funzioni pure: le usano punteggi, schermate e verifiche.
//
// Il campionato parte quando l'admin dà il via (`started`): il calendario nasce con le squadre di
// quel momento e poi non entra più nessuno. Le squadre si incontrano «all'italiana»: ogni giornata
// cambia l'avversario e in N-1 giornate (N pari) ciascuna ha incontrato tutte le altre, poi si
// ricomincia. Chi resta senza avversario (N dispari, o l'avversario è uscito) sfida la media della
// giornata. Le giornate già iniziate restano com'erano quando qualcuno esce (`frozen`).

/**
 * Le leghe nate prima del calendario a rotazione tengono il vecchio abbinamento nelle giornate
 * fino alla 13, già giocate o in corso al momento del cambio (29/11/2026).
 */
export const ROUND_ROBIN_FROM = 14;

/** Il nome dell'avversario di chi in una giornata non ne ha uno. */
export const AVERAGE_RIVAL = "Media della giornata";

export type H2hSegment = {
  from: number;
  to: number;
  /** Le squadre che erano nella lega in quelle giornate. */
  teams: string[];
};

export type H2hStart = {
  /** La prima giornata del calendario. */
  matchday: number;
  /** Le squadre al momento del via. */
  teams: string[];
  /** La lega aspettava il via: riaprendo le iscrizioni torna ad aspettarlo. */
  fresh: boolean;
};

export type H2hCalendar = {
  /** Da questa giornata vale il calendario a rotazione e chi è senza avversario sfida la media. */
  since: number;
  /** Il campionato aspetta il via dell'admin: finché è così non si contano risultati. */
  needsStart: boolean;
  /** Il via. Lo scrive solo il server. */
  started: H2hStart | null;
  /** Le giornate già iniziate quando è cambiato l'elenco delle squadre. Le scrive solo il server. */
  frozen: H2hSegment[];
  /** I fantapunti per giornata di chi è stato cancellato: servono a non cambiare i risultati. Nessun nome. */
  gone: Record<string, Record<string, number>>;
};

export type H2hRound = {
  pairs: { home: string; away: string }[];
  bye: string | null;
};

export type H2hPairing = {
  pairs: { home: string; away: string }[];
  /** Chi in questa giornata non ha un avversario. */
  alone: string[];
};

/** Il calendario di una lega nuova. */
export function newH2hCalendar(needsStart = false): H2hCalendar {
  return { since: 1, needsStart, started: null, frozen: [], gone: {} };
}

export function parseH2hCalendar(value: unknown): H2hCalendar {
  const source = value && typeof value === "object" ? value as Partial<H2hCalendar> : {};
  const since = Number(source.since);
  const frozen = Array.isArray(source.frozen)
    ? source.frozen.flatMap((item): H2hSegment[] => {
      const from = Math.trunc(Number(item?.from));
      const to = Math.trunc(Number(item?.to));
      if (!Number.isInteger(from) || !Number.isInteger(to) || to < from || !Array.isArray(item?.teams)) return [];
      return [{ from, to, teams: item.teams.filter((team): team is string => typeof team === "string") }];
    }).sort((left, right) => left.from - right.from)
    : [];
  const gone: H2hCalendar["gone"] = {};
  if (source.gone && typeof source.gone === "object") {
    for (const [teamId, weeks] of Object.entries(source.gone)) {
      if (!weeks || typeof weeks !== "object") continue;
      gone[teamId] = Object.fromEntries(Object.entries(weeks).filter(([, points]) => Number.isFinite(Number(points))).map(([week, points]) => [week, Number(points)]));
    }
  }
  const first = Math.trunc(Number(source.started?.matchday));
  const started = Number.isInteger(first) && first >= 1 && Array.isArray(source.started?.teams)
    ? {
      matchday: first,
      teams: source.started.teams.filter((team): team is string => typeof team === "string"),
      fresh: source.started.fresh === true,
    }
    : null;
  return {
    since: Number.isInteger(since) && since >= 1 ? since : ROUND_ROBIN_FROM,
    needsStart: source.needsStart === true && started === null,
    started,
    frozen,
    gone,
  };
}

/** Il metodo del cerchio: la prima squadra sta ferma, le altre ruotano di un posto a giornata. */
export function roundRobin(teamIds: readonly string[], matchday: number): H2hRound {
  const ids: (string | null)[] = [...teamIds].sort();
  if (ids.length === 0) return { pairs: [], bye: null };
  if (ids.length % 2 === 1) ids.push(null);
  const rounds = ids.length - 1;
  const index = Math.max(1, matchday) - 1;
  const turn = index % rounds;
  const others = ids.slice(1);
  const circle = [ids[0], ...others.slice(turn), ...others.slice(0, turn)];
  // Al giro successivo si invertono casa e trasferta.
  const swapped = Math.floor(index / rounds) % 2 === 1;
  const pairs: H2hRound["pairs"] = [];
  let bye: string | null = null;
  for (let at = 0; at < ids.length / 2; at += 1) {
    const first = circle[at];
    const second = circle[ids.length - 1 - at];
    if (first === null || second === null) {
      bye = first ?? second;
      continue;
    }
    const flip = swapped !== (at === 0 && turn % 2 === 1);
    pairs.push(flip ? { home: second, away: first } : { home: first, away: second });
  }
  return { pairs, bye };
}

/** Il vecchio abbinamento: vale solo per le giornate precedenti al cambio. */
function neighbours(teamIds: readonly string[], matchday: number): H2hRound {
  const ids = [...teamIds].sort();
  if (ids.length === 0) return { pairs: [], bye: null };
  const shift = (Math.max(1, matchday) - 1) % ids.length;
  const rotated = ids.slice(shift).concat(ids.slice(0, shift));
  const pairs: H2hRound["pairs"] = [];
  for (let at = 0; at + 1 < rotated.length; at += 2) pairs.push({ home: rotated[at], away: rotated[at + 1] });
  return { pairs, bye: rotated.length % 2 === 1 ? rotated[rotated.length - 1] : null };
}

/** Le squadre in calendario in una giornata: quelle di allora se è congelata, altrimenti quelle di oggi. */
export function teamsOfMatchday(calendar: H2hCalendar, currentTeams: readonly string[], matchday: number) {
  const segment = calendar.frozen.find((item) => matchday >= item.from && matchday <= item.to);
  return segment ? segment.teams : [...currentTeams];
}

export function matchdayPairing(calendar: H2hCalendar, currentTeams: readonly string[], matchday: number): H2hPairing {
  const present = teamsOfMatchday(calendar, currentTeams, matchday);
  const start = calendar.started;
  // Dopo il via il calendario è quello nato allora, contando le giornate da lì.
  const round = start && matchday >= start.matchday
    ? roundRobin(start.teams, matchday - start.matchday + 1)
    : matchday < calendar.since ? neighbours(present, matchday) : roundRobin(present, matchday);
  const here = new Set(present);
  const pairs = round.pairs.filter((pair) => here.has(pair.home) && here.has(pair.away));
  const paired = new Set(pairs.flatMap((pair) => [pair.home, pair.away]));
  return { pairs, alone: [...present].sort().filter((teamId) => !paired.has(teamId)) };
}

/** La media dei fantapunti delle altre squadre della giornata; `null` se non ce ne sono. */
export function othersAverage(teamId: string, present: readonly string[], pointsOf: (teamId: string) => number) {
  const others = present.filter((other) => other !== teamId);
  if (others.length === 0) return null;
  return Math.round((others.reduce((sum, other) => sum + pointsOf(other), 0) / others.length) * 100) / 100;
}

/** Tutte le squadre che compaiono nel calendario, anche quelle uscite. */
export function calendarTeams(calendar: H2hCalendar, currentTeams: readonly string[]) {
  return [...new Set([
    ...currentTeams,
    ...calendar.frozen.flatMap((segment) => segment.teams),
    ...(calendar.started?.teams ?? []),
  ])];
}

/**
 * Congela le giornate iniziate che non lo sono ancora, con le squadre di adesso.
 * `lastStarted` è l'ultima giornata della lega già iniziata. Senza niente di nuovo restituisce `null`.
 */
export function freezeCalendar(
  calendar: H2hCalendar,
  currentTeams: readonly string[],
  firstMatchday: number,
  lastStarted: number,
): H2hCalendar | null {
  const covered = calendar.frozen.reduce((last, segment) => Math.max(last, segment.to), firstMatchday - 1);
  if (lastStarted <= covered || currentTeams.length === 0) return null;
  return {
    ...calendar,
    frozen: [...calendar.frozen, { from: covered + 1, to: lastStarted, teams: [...currentTeams].sort() }],
  };
}
