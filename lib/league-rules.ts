import type { RulesetDefinition } from "@/lib/engine/calculator";
import { parseScoringHistory, type ScoringChange } from "@/lib/scoring-history";
import { parsePointAdjustments, type PointAdjustment } from "@/lib/point-adjustments";
import { matchdayPairing, newH2hCalendar, othersAverage, parseH2hCalendar, teamsOfMatchday, type H2hCalendar } from "@/lib/h2h";
import { cupDaysFor, DEFAULT_CUP, parseCup, type CupSettings } from "@/lib/cup";

export const BONUS_FIELDS = [
  { key: "goal", label: "Gol", fallback: 3 },
  { key: "assist", label: "Assist", fallback: 1 },
  { key: "yellow_card", label: "Ammonizione", fallback: -0.5 },
  { key: "red_card", label: "Espulsione", fallback: -1 },
  { key: "penalty_scored", label: "Rigore segnato", fallback: 3 },
  { key: "penalty_missed", label: "Rigore sbagliato", fallback: -3 },
  { key: "penalty_saved", label: "Rigore parato", fallback: 3 },
  { key: "own_goal", label: "Autogol", fallback: -2 },
  { key: "goal_conceded", label: "Gol subito", fallback: -1 },
] as const;

export type BonusKey = (typeof BONUS_FIELDS)[number]["key"];

export type CompetitionFormat = "classic" | "h2h" | "hybrid";

export type GoalBand = {
  min: number;
  goals: number;
};

export const COMPETITION_FORMATS: { id: CompetitionFormat; label: string; detail: string }[] = [
  { id: "classic", label: "Tutti contro tutti", detail: "Classifica a somma: ogni giornata i fantapunti si aggiungono al totale, senza gol." },
  { id: "h2h", label: "1 contro 1", detail: "Scontri diretti: ogni giornata sfidi una squadra. I fantapunti diventano gol, poi 3 punti a chi vince, 1 a testa se pari." },
  { id: "hybrid", label: "A fasi", detail: "Prima la regular season (tutti contro tutti o 1 contro 1), poi la coppa: le meglio classificate si sfidano a eliminazione diretta e passa chi fa più fantapunti." },
];

/**
 * Le scelte di chi crea la lega. L'eliminazione diretta è una lega «A fasi» senza regular season:
 * nel database resta lo stesso formato.
 */
export type GameMode = CompetitionFormat | "knockout";

export const GAME_MODES: { id: GameMode; label: string; detail: string }[] = [
  ...COMPETITION_FORMATS,
  { id: "knockout", label: "Eliminazione diretta", detail: "Coppa dalla prima giornata, senza classifica: accoppiamenti a sorteggio, passa chi fa più fantapunti. La lega finisce con la finale." },
];

export function gameModeOf(rules: Pick<LeagueRules, "format" | "phases">): GameMode {
  return isDirectCup(rules) ? "knockout" : rules.format;
}

export function gameModeLabel(rules: Pick<LeagueRules, "format" | "phases">) {
  const mode = gameModeOf(rules);
  return GAME_MODES.find((item) => item.id === mode)?.label ?? mode;
}

export const DEFAULT_GOAL_BANDS: GoalBand[] = [
  { min: 66, goals: 1 },
  { min: 72, goals: 2 },
  { min: 78, goals: 3 },
  { min: 84, goals: 4 },
  { min: 90, goals: 5 },
  { min: 96, goals: 6 },
];

export type MarketCheckpoint = {
  afterMatchday: number;
  changes: number;
};

export type LeaguePhase = {
  kind: "regular" | "knockout";
  format: "classic" | "h2h";
  fromMatchday: number;
  toMatchday: number;
};

export type LeagueRules = {
  format: CompetitionFormat;
  ranking: "sum" | "head_to_head";
  visibility: "private" | "public";
  enrollment: "closed" | "open";
  maxMembers: number | null;
  defenseEnabled: boolean;
  captainEnabled: boolean;
  captainMultiplier: 1 | 1.5 | 2;
  missedLineup: "carry" | "penalty";
  missedLineupPenalty: number;
  cleanSheetEnabled: boolean;
  cleanSheetPoints: number;
  bonusEnabled: Record<BonusKey, boolean>;
  bonusMalus: Record<BonusKey, number>;
  budget: number;
  exclusiveRosters: boolean;
  checkpoints: MarketCheckpoint[];
  /** Partita rinviata o sospesa: 6 politico, oppure senza voto (entra la panchina). */
  postponement: "political_six" | "no_vote";
  goalBands: GoalBand[];
  phases: LeaguePhase[];
  /** Bonus e malus diversi nelle giornate passate. Lo scrive solo il server (`lib/scoring-history.ts`). */
  scoringHistory: ScoringChange[];
  /** Squadre già dentro quando le iscrizioni sono state chiuse a lega iniziata. Lo scrive solo il server. */
  lateEntryKept: string[];
  /** Punteggi corretti dall'admin (`lib/point-adjustments.ts`). Li scrive solo il server. */
  pointAdjustments: PointAdjustment[];
  /** Calendario degli scontri diretti (`lib/h2h.ts`). Lo scrive solo il server. */
  h2h: H2hCalendar;
  /** La coppa delle leghe «A fasi» (`lib/cup.ts`). */
  cup: CupSettings;
};

/** `from` e `to` sono le giornate della lega: nelle fasi la coppa prende le ultime. */
export function defaultPhases(format: CompetitionFormat, from = 1, to = 38): LeaguePhase[] {
  if (format === "h2h") return [{ kind: "regular", format: "h2h", fromMatchday: from, toMatchday: to }];
  if (format === "hybrid" && to > from) {
    return hybridPhases("classic", from, to, cupDaysFor(DEFAULT_CUP.qualifiers, DEFAULT_CUP.length));
  }
  return [{ kind: "regular", format: "classic", fromMatchday: from, toMatchday: to }];
}

/**
 * Le due fasi: la regular season e poi la coppa, che occupa le ultime `cupDays` giornate.
 * Alla regular season resta sempre almeno una giornata.
 */
export function hybridPhases(regular: LeaguePhase["format"], from: number, to: number, cupDays: number): LeaguePhase[] {
  if (to <= from) return [{ kind: "regular", format: regular, fromMatchday: from, toMatchday: to }];
  const start = Math.min(Math.max(to - cupDays + 1, from + 1), to);
  return [
    { kind: "regular", format: regular, fromMatchday: from, toMatchday: start - 1 },
    { kind: "knockout", format: "h2h", fromMatchday: start, toMatchday: to },
  ];
}

/** Una lega «A fasi» che è solo coppa. */
export function isDirectCup(rules: Pick<LeagueRules, "format" | "phases">) {
  return rules.format === "hybrid" && rules.phases.length > 0 && rules.phases.every((phase) => phase.kind === "knockout");
}

export function directPhases(from: number, to: number): LeaguePhase[] {
  return [{ kind: "knockout", format: "h2h", fromMatchday: from, toMatchday: Math.max(from, to) }];
}

/**
 * Eliminazione diretta: la lega dura quanto serve al tabellone di queste squadre, senza
 * superare l'ultima giornata del campionato.
 */
export function directCupPhases(cup: Pick<CupSettings, "length">, from: number, teams: number, lastMatchday: number) {
  return directPhases(from, Math.min(from + cupDaysFor(Math.max(2, teams), cup.length) - 1, lastMatchday));
}

/** Cambiando le giornate della lega la coppa tiene la sua durata e continua a chiuderla. */
export function moveHybridPhases(phases: readonly LeaguePhase[], from: number, to: number): LeaguePhase[] {
  if (isDirectCup({ format: "hybrid", phases: [...phases] })) return directPhases(from, to);
  const regular = phases.find((phase) => phase.kind === "regular")?.format ?? "classic";
  const cup = phases.find((phase) => phase.kind === "knockout");
  const days = cup ? cup.toMatchday - cup.fromMatchday + 1 : cupDaysFor(DEFAULT_CUP.qualifiers, DEFAULT_CUP.length);
  return hybridPhases(regular, from, to, days);
}

/**
 * Le fasi di una lega «A fasi» adattate alle sue giornate: resta l'inizio della coppa chiesto,
 * la coppa finisce sempre con la lega e non restano giornate scoperte.
 */
export function fitHybridPhases(phases: readonly LeaguePhase[], from: number, to: number): LeaguePhase[] {
  if (isDirectCup({ format: "hybrid", phases: [...phases] })) return directPhases(from, to);
  const regular = phases.find((phase) => phase.kind === "regular")?.format ?? "classic";
  const cup = phases.find((phase) => phase.kind === "knockout");
  const days = cup ? to - cup.fromMatchday + 1 : cupDaysFor(DEFAULT_CUP.qualifiers, DEFAULT_CUP.length);
  return hybridPhases(regular, from, to, Math.max(1, days));
}

/** Il periodo della coppa, se la lega ne ha una. */
export function cupWindow(rules: Pick<LeagueRules, "format" | "phases">, range?: LeagueRange) {
  if (rules.format !== "hybrid") return null;
  const phase = rules.phases.find((item) => item.kind === "knockout");
  if (!phase) return null;
  const from = Math.max(phase.fromMatchday, range?.from ?? 1);
  const to = Math.min(phase.toMatchday, range?.to ?? phase.toMatchday);
  return to >= from ? { from, to } : null;
}

export type LeagueRange = { from: number; to: number };

export function inLeagueRange(range: LeagueRange, matchday: number) {
  return matchday >= range.from && matchday <= range.to;
}

/**
 * Le giornate scelte per una lega nuova: non si parte da una giornata già chiusa.
 * `next` è la prima giornata ancora da chiudere, `last` l'ultima del calendario.
 * Restituisce il messaggio da mostrare se la scelta non va bene.
 */
export function newLeagueRange(start: unknown, end: unknown, next: number, last: number): LeagueRange | string {
  const from = start === null || start === undefined || start === "" ? Number.NaN : Number(start);
  const to = end === undefined || end === null || end === "" ? last : Number(end);
  if (!Number.isInteger(from) || !Number.isInteger(to)) return "Scegli la giornata da cui parte la lega.";
  if (from < next) return `La giornata ${from} è già chiusa: la lega può partire dalla ${next}.`;
  if (to > last) return `Il calendario arriva alla giornata ${last}.`;
  if (from > to) return "La lega non può finire prima della giornata di inizio.";
  return { from, to };
}

export const DEFAULT_LEAGUE_RULES: LeagueRules = {
  format: "classic",
  ranking: "sum",
  visibility: "private",
  enrollment: "open",
  maxMembers: null,
  defenseEnabled: true,
  captainEnabled: true,
  captainMultiplier: 1,
  missedLineup: "carry",
  missedLineupPenalty: 0,
  cleanSheetEnabled: true,
  cleanSheetPoints: 1,
  bonusEnabled: Object.fromEntries(BONUS_FIELDS.map((field) => [field.key, true])) as Record<BonusKey, boolean>,
  bonusMalus: Object.fromEntries(BONUS_FIELDS.map((field) => [field.key, field.fallback])) as Record<BonusKey, number>,
  phases: defaultPhases("classic"),
  budget: 0,
  exclusiveRosters: false,
  checkpoints: [],
  postponement: "political_six",
  goalBands: DEFAULT_GOAL_BANDS.map((band) => ({ ...band })),
  scoringHistory: [],
  lateEntryKept: [],
  pointAdjustments: [],
  h2h: parseH2hCalendar(undefined),
  cup: parseCup(undefined),
};

function captainMultiplierOf(value: unknown): 1 | 1.5 | 2 {
  const parsed = numberOr(value, 1);
  if (Math.abs(parsed - 1.5) < 0.001) return 1.5;
  if (Math.abs(parsed - 2) < 0.001) return 2;
  return 1;
}

export function officeLineupMode(modes: readonly ("carry" | "penalty")[]) {
  if (modes.length === 0 || modes.some((mode) => mode === "carry")) return "carry" as const;
  return "penalty" as const;
}

function numberOr(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatOf(source: { format?: unknown; ranking?: unknown }): CompetitionFormat {
  if (source.format === "classic" || source.format === "h2h" || source.format === "hybrid") return source.format;
  return source.ranking === "head_to_head" ? "h2h" : "classic";
}

function goalBandsOf(value: unknown): GoalBand[] {
  if (!Array.isArray(value)) return DEFAULT_GOAL_BANDS.map((band) => ({ ...band }));
  const bands = value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { min?: unknown; goals?: unknown };
    const min = numberOr(row.min, Number.NaN);
    const goals = numberOr(row.goals, Number.NaN);
    if (!Number.isFinite(min) || !Number.isFinite(goals)) return [];
    return [{ min, goals: Math.max(0, Math.trunc(goals)) }];
  });
  return bands.sort((left, right) => left.min - right.min);
}

function checkpointsOf(value: unknown): MarketCheckpoint[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  return value.flatMap((item): MarketCheckpoint[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as { afterMatchday?: unknown; changes?: unknown };
    const afterMatchday = Math.trunc(numberOr(row.afterMatchday, Number.NaN));
    const changes = Math.trunc(numberOr(row.changes, Number.NaN));
    if (afterMatchday < 1 || changes < 1 || seen.has(afterMatchday)) return [];
    seen.add(afterMatchday);
    return [{ afterMatchday, changes }];
  }).sort((left, right) => left.afterMatchday - right.afterMatchday);
}

export function openCheckpoint(checkpoints: readonly MarketCheckpoint[], closedMatchdays: readonly number[]) {
  const closed = new Set(closedMatchdays);
  return checkpoints.find((item) => closed.has(item.afterMatchday) && !closed.has(item.afterMatchday + 1)) ?? null;
}

export function rosterChangeCount(before: readonly string[], after: readonly string[]) {
  const next = new Set(after);
  let leaving = 0;
  for (const playerId of new Set(before)) {
    if (!next.has(playerId)) leaving += 1;
  }
  return leaving;
}

export function sharedPlayerIds(playerIds: readonly string[], otherRosters: readonly (readonly string[])[]) {
  const taken = new Set(otherRosters.flat());
  return [...new Set(playerIds)].filter((playerId) => taken.has(playerId));
}

export function lineupAcceptsUpdate(now: number, deadline: number, status: string) {
  if (status === "locked" || status === "scored" || status === "final") return false;
  return now < deadline;
}

function phasesOf(format: CompetitionFormat, value: unknown): LeaguePhase[] {
  if (format !== "hybrid") return defaultPhases(format);
  if (!Array.isArray(value)) return defaultPhases("hybrid");
  const phases = value.flatMap((item): LeaguePhase[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<LeaguePhase>;
    const kind = row.kind === "knockout" ? "knockout" : row.kind === "regular" ? "regular" : null;
    const phaseFormat = row.format === "h2h" ? "h2h" : row.format === "classic" ? "classic" : null;
    const fromMatchday = Math.trunc(numberOr(row.fromMatchday, Number.NaN));
    const toMatchday = Math.trunc(numberOr(row.toMatchday, Number.NaN));
    if (!kind || !phaseFormat || fromMatchday < 1 || toMatchday < fromMatchday) return [];
    return [{ kind, format: kind === "knockout" ? "h2h" : phaseFormat, fromMatchday, toMatchday }];
  });
  if (phases.length === 0) return defaultPhases("hybrid");
  // Senza regular season è un'eliminazione diretta: una coppa sola.
  if (!phases.some((phase) => phase.kind === "regular")) return phases.slice(0, 1);
  return phases.slice(0, 4);
}

export function scoringPhase(rules: Pick<LeagueRules, "phases">, matchday: number): LeaguePhase {
  return rules.phases.find((phase) => matchday >= phase.fromMatchday && matchday <= phase.toMatchday)
    ?? rules.phases[0]
    ?? defaultPhases("classic")[0];
}

export function weekScoreMode(rules: Pick<LeagueRules, "phases">, matchday: number): "sum" | "head_to_head" | "knockout" {
  const phase = scoringPhase(rules, matchday);
  if (phase.kind === "knockout") return "knockout";
  return phase.format === "h2h" ? "head_to_head" : "sum";
}

export function parseLeagueRules(value: unknown, formatOverride?: unknown): LeagueRules {
  const source = value && typeof value === "object" ? value as Partial<LeagueRules> & { bonusMalus?: Record<string, unknown> } : {};
  const bonusMalus = { ...DEFAULT_LEAGUE_RULES.bonusMalus };
  const bonusEnabled = { ...DEFAULT_LEAGUE_RULES.bonusEnabled };
  const enabledSource = source.bonusEnabled as Partial<Record<BonusKey, unknown>> | undefined;
  for (const field of BONUS_FIELDS) {
    if (source.bonusMalus && source.bonusMalus[field.key] != null) {
      bonusMalus[field.key] = numberOr(source.bonusMalus[field.key], field.fallback);
    }
    if (enabledSource && enabledSource[field.key] != null) bonusEnabled[field.key] = enabledSource[field.key] !== false;
  }
  const format = formatOf({ format: formatOverride ?? source.format, ranking: source.ranking });
  const visibility = source.visibility === "public" ? "public" : "private";
  const enrollment = source.enrollment === "closed" ? "closed" : "open";
  const maxMembers = enrollment === "closed"
    ? Math.max(2, Math.trunc(numberOr(source.maxMembers, 8)))
    : null;
  const phases = phasesOf(format, source.phases);
  const cup = parseCup(source.cup);
  return {
    format,
    ranking: format === "h2h" ? "head_to_head" : "sum",
    visibility,
    enrollment,
    maxMembers,
    defenseEnabled: source.defenseEnabled !== false,
    captainEnabled: source.captainEnabled !== false,
    captainMultiplier: captainMultiplierOf(source.captainMultiplier),
    missedLineup: source.missedLineup === "penalty" ? "penalty" : "carry",
    missedLineupPenalty: numberOr(source.missedLineupPenalty, 0),
    cleanSheetEnabled: source.cleanSheetEnabled !== false,
    cleanSheetPoints: Math.max(0, numberOr(source.cleanSheetPoints, DEFAULT_LEAGUE_RULES.cleanSheetPoints)),
    bonusEnabled,
    bonusMalus,
    budget: 0,
    exclusiveRosters: source.exclusiveRosters === true,
    checkpoints: checkpointsOf(source.checkpoints),
    // La vecchia «attesa del recupero» non esiste più: vale il 6 politico.
    postponement: source.postponement === "no_vote" ? "no_vote" : "political_six",
    goalBands: goalBandsOf(source.goalBands),
    phases,
    scoringHistory: parseScoringHistory(source.scoringHistory),
    lateEntryKept: Array.isArray(source.lateEntryKept)
      ? [...new Set(source.lateEntryKept.filter((item): item is string => typeof item === "string"))]
      : [],
    pointAdjustments: parsePointAdjustments(source.pointAdjustments),
    h2h: parseH2hCalendar(source.h2h),
    // Nell'eliminazione diretta entrano tutte.
    cup: isDirectCup({ format, phases }) ? { ...cup, qualifiers: 0 } : cup,
  };
}

/** La lega a scontri diretti aspetta ancora il via dell'admin: non si contano risultati. */
export function awaitsStart(rules: Pick<LeagueRules, "phases" | "h2h">) {
  return rules.h2h.needsStart && hasHeadToHead(rules);
}

/** Dal via di un campionato a scontri diretti non entra più nessuno. */
export function startedChampionship(rules: Pick<LeagueRules, "phases" | "h2h">) {
  return rules.h2h.started !== null && hasHeadToHead(rules);
}

export const CHAMPIONSHIP_STARTED_MESSAGE = "Il campionato è già iniziato: in questa lega non si può più entrare.";

/** La lega ha giornate a scontri diretti. */
export function hasHeadToHead(rules: Pick<LeagueRules, "phases">) {
  return rules.phases.some((phase) => phase.kind === "regular" && phase.format === "h2h");
}

export function fantapuntiToGoals(points: number, bands: readonly GoalBand[]) {
  const ordered = [...bands].sort((left, right) => right.min - left.min);
  return ordered.find((band) => points >= band.min)?.goals ?? 0;
}

export function applyLeagueRules(definition: RulesetDefinition, rules: LeagueRules): RulesetDefinition {
  const defense = definition.defense_modifier;
  const bonusMalus = { ...definition.bonus_malus };
  for (const field of BONUS_FIELDS) {
    bonusMalus[field.key] = rules.bonusEnabled[field.key] === false ? 0 : rules.bonusMalus[field.key];
  }
  return {
    ...definition,
    bonus_malus: bonusMalus,
    postponement: rules.postponement,
    captain_modifier: rules.captainEnabled && rules.captainMultiplier === 1
      ? definition.captain_modifier
      : [{ min_inclusive: 0, points: 0 }],
    captain_multiplier: rules.captainEnabled ? rules.captainMultiplier : 1,
    clean_sheet: {
      enabled: rules.cleanSheetEnabled,
      points: rules.cleanSheetPoints,
    },
    defense_modifier: defense
      ? { ...defense, enabled: rules.defenseEnabled && defense.enabled !== false }
      : rules.defenseEnabled
        ? { enabled: true, basis: "voto", min_rated_defenders: 4, best_defenders: 3, bands: [
          { min: 6, points: 1 },
          { min: 6.5, points: 3 },
          { min: 7, points: 6 },
        ] }
        : { enabled: false, bands: [] },
  };
}

/** Chi incontra chi in una giornata. Senza calendario vale quello di una lega nuova. */
export function headToHeadPairings(teamIds: string[], weekNumber: number, calendar: H2hCalendar = newH2hCalendar()) {
  return matchdayPairing(calendar, teamIds, weekNumber);
}

/** I fantapunti di una giornata, anche di chi nel frattempo è stato cancellato. */
function duelPointsOf(fantasyPoints: ReadonlyMap<string, number>, calendar: H2hCalendar, weekNumber: number) {
  return (teamId: string) => fantasyPoints.get(teamId) ?? calendar.gone[teamId]?.[String(weekNumber)] ?? 0;
}

/**
 * La media che deve battere chi non ha un avversario. `null` nelle vecchie giornate, dove il riposo
 * vale 3 punti, e se non ci sono altre squadre.
 */
export function averageRival(
  teamId: string,
  teamIds: string[],
  weekNumber: number,
  fantasyPoints: ReadonlyMap<string, number>,
  calendar: H2hCalendar = newH2hCalendar(),
) {
  if (weekNumber < calendar.since) return null;
  return othersAverage(teamId, teamsOfMatchday(calendar, teamIds, weekNumber), duelPointsOf(fantasyPoints, calendar, weekNumber));
}

/**
 * I punti di classifica di una giornata di scontri: 3 a chi vince, 1 a testa se pari. Chi non ha
 * avversario sfida la media delle altre squadre (nelle vecchie giornate prendeva 3 punti).
 * `fantasyPoints` può contenere anche squadre uscite dalla lega; di quelle cancellate valgono
 * i fantapunti rimasti nel calendario.
 */
export function headToHeadPoints(
  teamIds: string[],
  weekNumber: number,
  fantasyPoints: Map<string, number>,
  goalBands?: readonly GoalBand[],
  calendar: H2hCalendar = newH2hCalendar(),
) {
  const awarded = new Map<string, number>();
  const { pairs, alone } = headToHeadPairings(teamIds, weekNumber, calendar);
  const pointsOf = duelPointsOf(fantasyPoints, calendar, weekNumber);
  const scoreOf = (points: number) => (goalBands && goalBands.length > 0 ? fantapuntiToGoals(points, goalBands) : points);
  const verdict = (mine: number, theirs: number) => (mine === theirs ? 1 : mine > theirs ? 3 : 0);
  for (const pair of pairs) {
    const home = scoreOf(pointsOf(pair.home));
    const away = scoreOf(pointsOf(pair.away));
    awarded.set(pair.home, verdict(home, away));
    awarded.set(pair.away, verdict(away, home));
  }
  for (const teamId of alone) {
    if (weekNumber < calendar.since) {
      awarded.set(teamId, 3);
      continue;
    }
    const average = averageRival(teamId, teamIds, weekNumber, fantasyPoints, calendar);
    awarded.set(teamId, average === null ? 1 : verdict(scoreOf(pointsOf(teamId)), scoreOf(average)));
  }
  return awarded;
}
