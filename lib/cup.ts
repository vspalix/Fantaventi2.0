// La coppa delle leghe «A fasi». Solo funzioni pure: le usano il server, le schermate e le verifiche.
//
// In ogni turno passa chi fa più fantapunti (somma delle giornate del turno). Se le squadre in
// coppa non sono 2, 4, 8, 16… le prime del tabellone saltano il primo turno.
// Con la regular season entrano le meglio classificate e a parità passa chi era più in alto.
// Nell'eliminazione diretta entrano tutte, in un ordine sorteggiato; a parità passa chi ha fatto
// più fantapunti nei turni precedenti, poi chi è uscito prima nel sorteggio.

/** Quante giornate dura un turno. */
export type CupLength = "one" | "final-two" | "two";

export type CupSettings = {
  /** Quante squadre vanno in coppa; 0 = tutte. */
  qualifiers: number;
  length: CupLength;
  /** Le qualificate in ordine di classifica, fissate a coppa iniziata. Le scrive solo il server. */
  seeds: string[];
  /** Chi è uscito dalla lega a tabellone fissato: da quella giornata è eliminato. Server. */
  out: Record<string, number>;
  /** I fantapunti per giornata di chi è stato cancellato: nessun nome. Server. */
  gone: Record<string, Record<string, number>>;
};

export const CUP_LENGTHS: { id: CupLength; label: string }[] = [
  { id: "one", label: "Una giornata a turno" },
  { id: "final-two", label: "Una giornata a turno, finale su due" },
  { id: "two", label: "Due giornate a turno" },
];

/** Oltre questo numero non si disegna un tabellone: protegge da valori scritti per sbaglio. */
export const MAX_CUP_TEAMS = 1024;

/** I tabelloni «pieni» proposti; 0 (tutte) si aggiunge a parte. */
export const CUP_SIZES = [2, 4, 8, 16, 32, 64, 128, 256] as const;

export const DEFAULT_CUP: CupSettings = { qualifiers: 8, length: "one", seeds: [], out: {}, gone: {} };

export function parseCup(value: unknown): CupSettings {
  const source = value && typeof value === "object" ? value as Partial<CupSettings> : {};
  const asked = Math.trunc(Number(source.qualifiers ?? DEFAULT_CUP.qualifiers));
  const qualifiers = asked === 0 || asked >= 2 ? Math.min(asked, MAX_CUP_TEAMS) : DEFAULT_CUP.qualifiers;
  const length: CupLength = source.length === "two" || source.length === "final-two" ? source.length : "one";
  const seeds = Array.isArray(source.seeds)
    ? [...new Set(source.seeds.filter((item): item is string => typeof item === "string"))]
    : [];
  const out: CupSettings["out"] = {};
  if (source.out && typeof source.out === "object") {
    for (const [teamId, matchday] of Object.entries(source.out)) {
      if (Number.isFinite(Number(matchday))) out[teamId] = Number(matchday);
    }
  }
  const gone: CupSettings["gone"] = {};
  if (source.gone && typeof source.gone === "object") {
    for (const [teamId, weeks] of Object.entries(source.gone)) {
      if (!weeks || typeof weeks !== "object") continue;
      gone[teamId] = Object.fromEntries(Object.entries(weeks).filter(([, points]) => Number.isFinite(Number(points))).map(([week, points]) => [week, Number(points)]));
    }
  }
  return { qualifiers: Number.isFinite(qualifiers) ? qualifiers : DEFAULT_CUP.qualifiers, length, seeds, out, gone };
}

/** I turni che servono per arrivare a un vincitore. */
export function cupRoundCount(teams: number) {
  let rounds = 0;
  while (2 ** rounds < teams) rounds += 1;
  return rounds;
}

/** Le giornate che servono a un tabellone di tante squadre. */
export function cupDaysFor(teams: number, length: CupLength) {
  const rounds = Math.max(1, cupRoundCount(teams));
  if (length === "two") return rounds * 2;
  return length === "final-two" ? rounds + 1 : rounds;
}

/** Le giornate da riservare: con «tutte» contano le squadre previste. */
export function cupPlanDays(cup: Pick<CupSettings, "qualifiers" | "length">, expectedTeams: number) {
  return cupDaysFor(cup.qualifiers === 0 ? Math.max(2, expectedTeams) : cup.qualifiers, cup.length);
}

/** Quante squadre può avere un tabellone con queste giornate: ogni turno ne vale almeno una. */
export function cupCapacity(days: number) {
  return days >= 20 ? Number.MAX_SAFE_INTEGER : 2 ** Math.max(0, days);
}

/** Quante squadre entrano davvero: quelle chieste, se ci sono e se le giornate bastano. */
export function cupSize(qualifiers: number, teams: number, days: number) {
  const asked = qualifiers === 0 ? teams : Math.min(qualifiers, teams);
  const fits = Math.min(asked, cupCapacity(days));
  return fits >= 2 ? fits : 0;
}

/** Il tabellone che conviene proporre: la potenza di due più grande sotto il numero di squadre, fino a 32. */
export function suggestedQualifiers(teams: number) {
  let size = 2;
  while (size * 2 < teams && size < 32) size *= 2;
  return size;
}

/**
 * Le giornate di ogni turno dentro il periodo della coppa. Si divide in parti uguali e
 * quelle che avanzano allungano gli ultimi turni, quindi nessuna giornata resta vuota.
 */
export function cupSchedule(teams: number, from: number, to: number) {
  const rounds = cupRoundCount(teams);
  const days = to - from + 1;
  if (rounds === 0 || days < rounds) return [];
  const base = Math.floor(days / rounds);
  const extra = days % rounds;
  let next = from;
  return Array.from({ length: rounds }, (_, index) => {
    const long = base + (index >= rounds - extra ? 1 : 0);
    const matchdays = Array.from({ length: long }, (__, at) => next + at);
    next += long;
    return matchdays;
  });
}

/** Il nome di un turno, contando quante squadre ci arrivano. */
export function cupRoundName(index: number, teams: number) {
  const rounds = cupRoundCount(teams);
  const slots = 2 ** (rounds - index);
  // Con qualche squadra che salta il primo turno, quello è un preliminare.
  if (index === 0 && rounds > 1 && teams < slots) return "Turno preliminare";
  if (slots === 2) return "Finale";
  if (slots === 4) return "Semifinali";
  if (slots === 8) return "Quarti di finale";
  if (slots === 16) return "Ottavi di finale";
  if (slots === 32) return "Sedicesimi di finale";
  if (slots === 64) return "Trentaduesimi di finale";
  return `Turno ${index + 1}`;
}

/** L'ordine delle teste di serie: 1ª e 2ª si possono incontrare solo in finale. */
export function seedOrder(size: number) {
  let order = [1];
  while (order.length < size) {
    const mirror = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, mirror - seed]);
  }
  return order;
}

/** Gli accoppiamenti del primo turno, per numero di classifica; `null` = passa il turno senza giocare. */
export function firstRoundPairs(teams: number): { home: number; away: number | null }[] {
  const size = 2 ** cupRoundCount(teams);
  const order = seedOrder(size);
  const pairs: { home: number; away: number | null }[] = [];
  for (let at = 0; at + 1 < order.length; at += 2) {
    const [first, second] = [order[at], order[at + 1]].sort((left, right) => left - right);
    pairs.push({ home: first, away: second <= teams ? second : null });
  }
  return pairs;
}

export type CupCandidate = {
  teamId: string;
  teamName: string;
  /** Punti in classifica a fine regular season. */
  points: number;
  /** Negli scontri diretti i fantapunti, che decidono a parità di punti come in classifica. */
  tieBreak?: number;
  /** Gli stessi senza i punti di ingresso. */
  realPoints: number;
  fantasyPoints: number;
  /** Giornate di regular season giocate. */
  played: number;
};

/** Le qualificate in ordine di classifica: punti, spareggio degli scontri, punti senza ingresso, fantapunti, nome. Chi non ha giocato resta fuori. */
export function seedTeams(candidates: readonly CupCandidate[], qualifiers: number, days: number) {
  const ranked = candidates
    .filter((item) => item.played > 0)
    .sort((left, right) => right.points - left.points
      || (right.tieBreak ?? 0) - (left.tieBreak ?? 0)
      || right.realPoints - left.realPoints
      || right.fantasyPoints - left.fantasyPoints
      || left.teamName.localeCompare(right.teamName, "it")
      || left.teamId.localeCompare(right.teamId));
  return ranked.slice(0, cupSize(qualifiers, ranked.length, days)).map((item) => item.teamId);
}

/** Un numero ripetibile da un testo (FNV-1a con una rimescolata finale). */
function scramble(text: string) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/**
 * Il sorteggio dell'eliminazione diretta. L'ordine dipende solo dalla lega e dalle squadre,
 * quindi rifacendolo esce sempre lo stesso.
 */
export function drawTeams(leagueId: string, teamIds: readonly string[]) {
  return [...new Set(teamIds)]
    .map((teamId) => ({ teamId, ticket: scramble(`${leagueId}:${teamId}`) }))
    .sort((left, right) => left.ticket - right.ticket || left.teamId.localeCompare(right.teamId))
    .map((item) => item.teamId);
}

/** Un posto del tabellone: una squadra, «ancora da decidere», oppure nessuno. */
export type CupSlot = { seed: number; teamId: string } | "tbd" | null;

export type CupMatch = {
  home: CupSlot;
  away: CupSlot;
  /** I fantapunti per giornata del turno; `null` dove la giornata non è calcolata. */
  homeLegs: (number | null)[];
  awayLegs: (number | null)[];
  winner: { seed: number; teamId: string } | null;
  /**
   * Come è passato: più punti; a parità la classifica, i turni precedenti o il sorteggio;
   * turno saltato; avversaria uscita.
   */
  reason: "points" | "ranking" | "previous" | "draw" | "bye" | "forfeit" | null;
};

export type CupRound = {
  name: string;
  matchdays: number[];
  /** Tutte le giornate del turno sono calcolate. */
  settled: boolean;
  matches: CupMatch[];
};

export type CupBracket = {
  rounds: CupRound[];
  champion: { seed: number; teamId: string } | null;
};

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Chi è uscito dalla lega a tabellone fissato non gioca più i turni successivi. */
export function cupForfeits(members: ReadonlySet<string>, out: CupSettings["out"]) {
  return (teamId: string, lastMatchday: number, settled: boolean) => {
    if (members.has(teamId)) return false;
    const left = out[teamId];
    return left === undefined ? !settled : left <= lastMatchday;
  };
}

export function cupTotal(legs: readonly (number | null)[]) {
  const known = legs.filter((value): value is number => value !== null);
  return known.length === 0 ? null : round2(known.reduce((sum, value) => sum + value, 0));
}

/**
 * Il tabellone con i risultati. `pointsOf` restituisce `null` per le giornate non calcolate;
 * `forfeits` dice se una squadra non gioca più quel turno (è uscita dalla lega).
 */
export function buildCupBracket(input: {
  seeds: readonly string[];
  from: number;
  to: number;
  pointsOf: (teamId: string, matchday: number) => number | null;
  forfeits?: (teamId: string, lastMatchday: number, settled: boolean) => boolean;
  /** La giornata è calcolata. */
  isSettled: (matchday: number) => boolean;
  /** Eliminazione diretta: l'ordine è un sorteggio, a parità contano prima i turni precedenti. */
  drawn?: boolean;
}): CupBracket {
  const teams = input.seeds.length;
  const schedule = cupSchedule(teams, input.from, input.to);
  if (schedule.length === 0) return { rounds: [], champion: null };
  const slotOf = (seed: number): CupSlot => (seed <= teams ? { seed, teamId: input.seeds[seed - 1] } : null);
  let entrants: CupSlot[] = seedOrder(2 ** schedule.length).map(slotOf);
  const rounds: CupRound[] = [];
  for (const [index, matchdays] of schedule.entries()) {
    const settled = matchdays.every((matchday) => input.isSettled(matchday));
    const last = matchdays[matchdays.length - 1];
    const matches: CupMatch[] = [];
    const winners: CupSlot[] = [];
    for (let at = 0; at < entrants.length; at += 2) {
      let home = entrants[at];
      let away = entrants[at + 1];
      // In casa chi è meglio classificato; un posto vuoto o da decidere va in trasferta.
      if (weight(away) < weight(home)) [home, away] = [away, home];
      const legsOf = (slot: CupSlot) => matchdays.map((matchday) => (
        slot && slot !== "tbd" && input.isSettled(matchday) ? input.pointsOf(slot.teamId, matchday) ?? 0 : null
      ));
      const match: CupMatch = { home, away, homeLegs: legsOf(home), awayLegs: legsOf(away), winner: null, reason: null };
      if (home && home !== "tbd" && away === null) {
        match.winner = home;
        match.reason = "bye";
        match.homeLegs = matchdays.map(() => null);
      } else if (home && home !== "tbd" && away && away !== "tbd") {
        const homeLeft = input.forfeits?.(home.teamId, last, settled) ?? false;
        const awayLeft = input.forfeits?.(away.teamId, last, settled) ?? false;
        if (homeLeft !== awayLeft) {
          match.winner = homeLeft ? away : home;
          match.reason = "forfeit";
        } else if (settled) {
          const first = cupTotal(match.homeLegs) ?? 0;
          const second = cupTotal(match.awayLegs) ?? 0;
          if (first !== second) {
            match.winner = second > first ? away : home;
            match.reason = "points";
          } else if (input.drawn) {
            const earlier = (teamId: string) => {
              let sum = 0;
              for (let matchday = input.from; matchday < matchdays[0]; matchday += 1) sum += input.pointsOf(teamId, matchday) ?? 0;
              return round2(sum);
            };
            const before = earlier(home.teamId);
            const other = earlier(away.teamId);
            match.winner = other > before ? away : home;
            match.reason = other === before ? "draw" : "previous";
          } else {
            // A parità passa chi era meglio classificato, che qui è sempre in casa.
            match.winner = home;
            match.reason = "ranking";
          }
        }
      }
      matches.push(match);
      winners.push(match.winner ?? (home === null && away === null ? null : "tbd"));
    }
    rounds.push({ name: cupRoundName(index, teams), matchdays, settled, matches });
    entrants = winners;
  }
  const final = entrants[0];
  return { rounds, champion: final && final !== "tbd" ? final : null };
}

function weight(slot: CupSlot) {
  if (slot === null) return Number.MAX_SAFE_INTEGER;
  return slot === "tbd" ? Number.MAX_SAFE_INTEGER - 1 : slot.seed;
}
