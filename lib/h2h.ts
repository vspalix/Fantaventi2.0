// Il calendario degli scontri diretti. Funzioni pure: le usano punteggi, schermate e verifiche.
//
// Le squadre si incontrano «all'italiana»: ogni giornata cambia l'avversario e in N-1 giornate
// (N pari) ciascuna ha incontrato tutte le altre, poi si ricomincia. Con N dispari una riposa.
// Quando qualcuno entra o esce, le giornate già iniziate restano com'erano (`frozen`).

/**
 * Le leghe nate prima del calendario a rotazione tengono il vecchio abbinamento nelle giornate
 * fino alla 13, già giocate o in corso al momento del cambio (29/11/2026).
 */
export const ROUND_ROBIN_FROM = 14;

export type H2hSegment = {
  from: number;
  to: number;
  /** Le squadre che erano nella lega in quelle giornate. */
  teams: string[];
};

export type H2hCalendar = {
  /** Da questa giornata vale il calendario a rotazione. */
  since: number;
  /** Le giornate già iniziate quando è cambiato l'elenco delle squadre. Le scrive solo il server. */
  frozen: H2hSegment[];
  /** I fantapunti per giornata di chi è stato cancellato: servono a non cambiare i risultati. Nessun nome. */
  gone: Record<string, Record<string, number>>;
};

export type H2hPairing = {
  pairs: { home: string; away: string }[];
  bye: string | null;
};

/** Il calendario di una lega nuova. */
export function newH2hCalendar(): H2hCalendar {
  return { since: 1, frozen: [], gone: {} };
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
  return { since: Number.isInteger(since) && since >= 1 ? since : ROUND_ROBIN_FROM, frozen, gone };
}

/** Il metodo del cerchio: la prima squadra sta ferma, le altre ruotano di un posto a giornata. */
export function roundRobin(teamIds: readonly string[], matchday: number): H2hPairing {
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
  const pairs: H2hPairing["pairs"] = [];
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
function neighbours(teamIds: readonly string[], matchday: number): H2hPairing {
  const ids = [...teamIds].sort();
  if (ids.length === 0) return { pairs: [], bye: null };
  const shift = (Math.max(1, matchday) - 1) % ids.length;
  const rotated = ids.slice(shift).concat(ids.slice(0, shift));
  const pairs: H2hPairing["pairs"] = [];
  for (let at = 0; at + 1 < rotated.length; at += 2) pairs.push({ home: rotated[at], away: rotated[at + 1] });
  return { pairs, bye: rotated.length % 2 === 1 ? rotated[rotated.length - 1] : null };
}

/** Le squadre in calendario in una giornata: quelle di allora se è congelata, altrimenti quelle di oggi. */
export function teamsOfMatchday(calendar: H2hCalendar, currentTeams: readonly string[], matchday: number) {
  const segment = calendar.frozen.find((item) => matchday >= item.from && matchday <= item.to);
  return segment ? segment.teams : [...currentTeams];
}

export function matchdayPairing(calendar: H2hCalendar, currentTeams: readonly string[], matchday: number): H2hPairing {
  const teams = teamsOfMatchday(calendar, currentTeams, matchday);
  return matchday < calendar.since ? neighbours(teams, matchday) : roundRobin(teams, matchday);
}

/** Tutte le squadre che compaiono nel calendario, anche quelle uscite. */
export function calendarTeams(calendar: H2hCalendar, currentTeams: readonly string[]) {
  return [...new Set([...currentTeams, ...calendar.frozen.flatMap((segment) => segment.teams)])];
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
