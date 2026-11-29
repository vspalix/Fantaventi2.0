// La coppa delle leghe «A fasi»: tabellone con qualsiasi numero di squadre, leghe numerose pari e
// dispari, chi passa, ingressi e uscite a coppa iniziata. Finto Supabase: nessun database vero.
//   npx tsx scripts/test-cup.ts            le verifiche
//   npx tsx scripts/test-cup.ts --racconto le verifiche e il tabellone di ogni lega simulata
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";
import {
  buildCupBracket,
  cupCapacity,
  cupDaysFor,
  cupRoundCount,
  cupRoundName,
  cupSchedule,
  cupSize,
  drawTeams,
  firstRoundPairs,
  parseCup,
  seedTeams,
  suggestedQualifiers,
  type CupBracket,
  type CupLength,
  type CupSlot,
} from "../lib/cup";
import {
  DEFAULT_LEAGUE_RULES,
  defaultPhases,
  directCupPhases,
  fitHybridPhases,
  gameModeOf,
  headToHeadPoints,
  hybridPhases,
  parseLeagueRules,
  weekScoreMode,
  type LeaguePhase,
  type LeagueRules,
} from "../lib/league-rules";
import { buildOfficialRegulation } from "../lib/rules/official-regulation";

const failures: string[] = [];
let total = 0;
function check(name: string, ok: boolean, detail = "") {
  total += 1;
  if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
}
const tell = process.argv.includes("--racconto");
const say = (line: string) => { if (tell) console.log(line); };

/** Numeri «a caso» ma sempre uguali, per ripetere la stessa prova. */
function random(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const isTeam = (slot: CupSlot): slot is { seed: number; teamId: string } => slot !== null && slot !== "tbd";

/** Controlla un tabellone giocato fino in fondo contro i punti dati, senza fidarsi del suo calcolo. */
function audit(bracket: CupBracket, seeds: readonly string[], points: (teamId: string, matchday: number) => number, drawn = false) {
  const from = bracket.rounds[0]?.matchdays[0] ?? 1;
  const wrong: string[] = [];
  let alive = new Set(seeds);
  let played = 0;
  for (const [index, round] of bracket.rounds.entries()) {
    const seen: string[] = [];
    const through = new Set<string>();
    for (const match of round.matches) {
      const sides = [match.home, match.away].filter(isTeam);
      seen.push(...sides.map((side) => side.teamId));
      if (!match.winner) {
        wrong.push(`${round.name}: sfida senza vincente`);
        continue;
      }
      through.add(match.winner.teamId);
      if (sides.length === 1) {
        if (index !== 0) wrong.push(`${round.name}: salta il turno oltre il primo`);
        continue;
      }
      played += 1;
      const [first, second] = sides;
      const sum = (teamId: string) => Math.round(round.matchdays.reduce((acc, matchday) => acc + points(teamId, matchday), 0) * 100) / 100;
      const a = sum(first.teamId);
      const b = sum(second.teamId);
      // A parità: nell'eliminazione diretta i turni precedenti, poi l'ordine del tabellone.
      const earlier = (teamId: string) => Array.from({ length: round.matchdays[0] - from }, (_, at) => points(teamId, from + at)).reduce((acc, value) => acc + value, 0);
      const c = drawn ? earlier(first.teamId) : 0;
      const d = drawn ? earlier(second.teamId) : 0;
      const expected = a > b ? first : b > a ? second : c > d ? first : d > c ? second : first.seed < second.seed ? first : second;
      if (match.winner.teamId !== expected.teamId) wrong.push(`${round.name}: ${first.seed}ª ${a} contro ${second.seed}ª ${b}, passata la ${match.winner.seed}ª`);
    }
    if (seen.length !== alive.size || new Set(seen).size !== seen.length || seen.some((teamId) => !alive.has(teamId))) {
      wrong.push(`${round.name}: in campo ${seen.length} squadre invece di ${alive.size}`);
    }
    alive = through;
  }
  if (played !== seeds.length - 1) wrong.push(`sfide giocate ${played} invece di ${seeds.length - 1}`);
  if (alive.size !== 1 || !bracket.champion || !alive.has(bracket.champion.teamId)) wrong.push("manca un solo vincitore");
  return wrong;
}

function pureChecks() {
  // --- Il tabellone con ogni numero di squadre, pari e dispari
  const sizes = [...Array.from({ length: 258 }, (_, index) => index + 2), 500, 511, 512, 513, 1000, 1001];
  const broken: string[] = [];
  const unfair: string[] = [];
  for (const size of sizes) {
    const seeds = Array.from({ length: size }, (_, index) => `t${index + 1}`);
    const rounds = cupRoundCount(size);
    const roll = random(size);
    const scores = new Map<string, number>();
    const points = (teamId: string, matchday: number) => {
      const key = `${teamId}:${matchday}`;
      if (!scores.has(key)) scores.set(key, 60 + Math.floor(roll() * 40) / 2);
      return scores.get(key)!;
    };
    const bracket = buildCupBracket({ seeds, from: 1, to: rounds, pointsOf: points, isSettled: () => true });
    const wrong = audit(bracket, seeds, points);
    if (wrong.length > 0 || bracket.rounds.length !== rounds) broken.push(`${size}: ${wrong[0] ?? "turni sbagliati"}`);
    const pairs = firstRoundPairs(size);
    const byes = pairs.filter((pair) => pair.away === null).map((pair) => pair.home).sort((left, right) => left - right);
    const expectedByes = 2 ** rounds - size;
    if (byes.length !== expectedByes || byes.some((seed, index) => seed !== index + 1)) unfair.push(`${size}: saltano ${byes.join()}`);
    // Se passa sempre la meglio classificata, ogni turno resta con le prime 1, 2, 4, 8…
    const chalk = buildCupBracket({ seeds, from: 1, to: rounds, pointsOf: (teamId) => 10_000 - Number(teamId.slice(1)), isSettled: () => true });
    for (const [index, round] of chalk.rounds.entries()) {
      const slots = 2 ** (rounds - index);
      const mirrored = index === 0
        ? round.matches.every((match) => !isTeam(match.home) || !isTeam(match.away) || match.home.seed + match.away.seed === slots + 1)
        : round.matches.every((match) => isTeam(match.home) && isTeam(match.away) && match.home.seed + match.away.seed === slots + 1);
      if (!mirrored) unfair.push(`${size}: ${round.name} con accoppiamenti storti`);
    }
  }
  check(`Da 2 a 1001 squadre: un solo vincitore, nessuna sfida persa, passa chi fa più fantapunti`, broken.length === 0, broken.slice(0, 3).join(" | "));
  check("Saltano il turno solo le prime; la 1ª e la 2ª si incontrano solo in finale", unfair.length === 0, unfair.slice(0, 3).join(" | "));

  // --- Le giornate: nessuna resta vuota
  const holes: string[] = [];
  for (let size = 2; size <= 70; size += 1) {
    for (let days = cupRoundCount(size); days <= 20; days += 1) {
      const schedule = cupSchedule(size, 10, 10 + days - 1);
      const flat = schedule.flat();
      const lengths = schedule.map((round) => round.length);
      const ordered = lengths.every((length, index) => index === 0 || length >= lengths[index - 1]);
      if (flat.length !== days || flat.some((matchday, index) => matchday !== 10 + index) || !ordered || Math.max(...lengths) - Math.min(...lengths) > 1) holes.push(`${size}/${days}: ${lengths.join()}`);
    }
  }
  check("Le giornate della coppa si usano tutte, in parti uguali e le avanzate agli ultimi turni", holes.length === 0, holes.slice(0, 3).join(" | "));
  const lengths = (["one", "final-two", "two"] as CupLength[]).map((length) => cupSchedule(8, 1, cupDaysFor(8, length)).map((round) => round.length).join(""));
  check("Durata dei turni: una giornata, finale su due, due a turno", lengths.join() === "111,112,222", lengths.join());
  check("Troppe qualificate per le giornate: entrano le prime che ci stanno", cupSize(0, 101, 4) === 16 && cupSize(32, 101, 3) === 8 && cupSize(8, 101, 7) === 8);
  check("Meno squadre delle qualificate: vanno tutte; con una sola niente coppa", cupSize(16, 11, 4) === 11 && cupSize(8, 1, 3) === 0 && cupSize(0, 2, 1) === 2);
  check("Tabellone consigliato", [2, 3, 4, 5, 8, 9, 16, 17, 33, 101, 1000].map(suggestedQualifiers).join() === "2,2,2,4,4,8,8,16,32,32,32");
  check("Nomi dei turni", [0, 1, 2, 3].map((index) => cupRoundName(index, 16)).join() === "Ottavi di finale,Quarti di finale,Semifinali,Finale"
    && [0, 1, 2, 3].map((index) => cupRoundName(index, 11)).join() === "Turno preliminare,Quarti di finale,Semifinali,Finale"
    && cupRoundName(0, 2) === "Finale" && cupRoundName(0, 3) === "Turno preliminare" && cupRoundName(0, 101) === "Turno preliminare");

  // --- Eliminazione diretta: sorteggio, dispari, parità
  const people = Array.from({ length: 11 }, (_, index) => `squadra-${index + 1}`);
  const draw = drawTeams("lega-a", people);
  check("Sorteggio: tutte, una volta, sempre uguale per la stessa lega", draw.length === 11 && new Set(draw).size === 11
    && drawTeams("lega-a", [...people].reverse()).join() === draw.join() && drawTeams("lega-b", people).join() !== draw.join() && draw.join() !== people.join());
  const firsts = new Map<string, number>();
  for (let league = 0; league < 2200; league += 1) {
    const first = drawTeams(`lega-${league}`, people)[0];
    firsts.set(first, (firsts.get(first) ?? 0) + 1);
  }
  check("Sorteggio: nessuna squadra è favorita", firsts.size === 11 && [...firsts.values()].every((count) => count > 140 && count < 260), [...firsts.values()].join());
  const odd: string[] = [];
  for (let size = 2; size <= 130; size += 1) {
    const rounds = cupRoundCount(size);
    const pairs = firstRoundPairs(size);
    const skip = pairs.filter((pair) => pair.away === null).length;
    // Al primo turno giocano quelle in più; dal secondo il numero è pieno.
    if (skip !== 2 ** rounds - size || pairs.length - skip !== size - 2 ** (rounds - 1) || pairs.length !== 2 ** (rounds - 1)) odd.push(`${size}: ${skip}`);
    const seeds = drawTeams("lega", Array.from({ length: size }, (_, index) => `t${index}`));
    const roll = random(size + 5);
    const scores = new Map<string, number>();
    const points = (teamId: string, matchday: number) => {
      const key = `${teamId}:${matchday}`;
      if (!scores.has(key)) scores.set(key, 66 + Math.floor(roll() * 4));
      return scores.get(key)!;
    };
    for (let matchday = 1; matchday <= rounds * 2; matchday += 1) seeds.forEach((teamId) => points(teamId, matchday));
    const bracket = buildCupBracket({ seeds, from: 1, to: rounds * 2, pointsOf: points, isSettled: () => true, drawn: true });
    const wrong = audit(bracket, seeds, points, true);
    if (wrong.length > 0 || bracket.rounds.slice(1).some((round) => round.matches.some((match) => match.reason === "bye"))) odd.push(`${size}: ${wrong[0] ?? "salta un turno dopo il primo"}`);
  }
  check("Diretta da 2 a 130 squadre: saltano solo al primo turno quelle che servono, e vince una sola", odd.length === 0, odd.slice(0, 3).join(" | "));
  const tie = (second: Record<string, number>) => buildCupBracket({
    seeds: ["a", "b", "c", "d"], from: 1, to: 2, isSettled: () => true, drawn: true,
    pointsOf: (teamId, matchday) => (matchday === 1 ? second[teamId] ?? 60 : 70),
  }).rounds[1].matches[0];
  const byHistory = tie({ a: 62, d: 61, b: 75, c: 61 });
  const byDraw = tie({ a: 75, d: 61, b: 75, c: 61 });
  check("Parità in finale: prima i turni precedenti, poi il sorteggio", byHistory.reason === "previous" && byHistory.winner?.teamId === "b" && byDraw.reason === "draw" && byDraw.winner?.teamId === "a", `${byHistory.reason} ${byDraw.reason}`);
  const direct = (teams: number, length: CupLength, from = 5) => directCupPhases({ length }, from, teams, 38)[0];
  check("Diretta: la lega dura quanto il tabellone", [direct(1, "one"), direct(8, "one"), direct(9, "one"), direct(11, "two"), direct(5, "final-two"), direct(64, "one", 36)].map((phase) => phase.toMatchday).join() === "5,7,8,12,8,38");
  check("Posti in base alle giornate rimaste", cupCapacity(1) === 2 && cupCapacity(3) === 8 && cupCapacity(0) === 1 && cupCapacity(33) > 1_000_000);
  const kept = parseLeagueRules({ format: "hybrid", phases: [{ kind: "knockout", format: "h2h", fromMatchday: 5, toMatchday: 8 }], cup: { qualifiers: 8 } });
  check("La diretta si salva e si rilegge così com'è, con tutte in coppa", gameModeOf(kept) === "knockout" && kept.phases.length === 1 && kept.cup.qualifiers === 0 && weekScoreMode(kept, 1) === "knockout" && weekScoreMode(kept, 30) === "knockout"
    && gameModeOf(parseLeagueRules({ format: "hybrid" })) === "hybrid" && parseCup({ qualifiers: 5_000_000 }).qualifiers === 1024);
  const rulebook = buildOfficialRegulation("Lega", kept);
  check("Regolamento della diretta: sorteggio, dispari, parità, ingresso", ["**Eliminazione diretta**", "dalla giornata **5**", "11 squadre passano in 5", "estratte nel sorteggio", "uscito prima nel sorteggio", "non c'è ingresso in media", "finisce con la finale"].every((text) => rulebook.includes(text))
    && !rulebook.includes("Regular season**, giornate") && !rulebook.includes("La lega è aperta"), rulebook.slice(0, 200));
  check("Regolamento «A fasi»: a coppa iniziata non si entra", buildOfficialRegulation("Lega", parseLeagueRules({ format: "hybrid", phases: hybridPhases("classic", 13, 38, 3) })).includes("non entra più nessuno"));

  // --- Qualificate
  const candidate = (teamId: string, points: number, fantasyPoints: number, played = 5, realPoints = points) => ({ teamId, teamName: teamId, points, realPoints, fantasyPoints, played });
  const seeded = seedTeams([candidate("d", 9, 300), candidate("c", 12, 280), candidate("b", 9, 310), candidate("a", 20, 100, 0), candidate("e", 9, 300, 5, 6), candidate("f", 9, 300)], 4, 2);
  check("Ordine: classifica, punti senza ingresso, fantapunti, nome; chi non ha giocato resta fuori", seeded.join() === "c,b,d,f", seeded.join());

  // --- Fasi e impostazioni
  const phases = hybridPhases("h2h", 13, 38, 3);
  check("Fasi: la coppa prende le ultime giornate che servono", phases.map((phase) => `${phase.kind}:${phase.format}:${phase.fromMatchday}-${phase.toMatchday}`).join() === "regular:h2h:13-35,knockout:h2h:36-38");
  check("Cambiando l'ultima giornata la coppa finisce con la lega", fitHybridPhases(phases, 13, 37).map((phase) => `${phase.fromMatchday}-${phase.toMatchday}`).join() === "13-35,36-37");
  check("Alla regular season resta almeno una giornata", hybridPhases("classic", 36, 38, 10).map((phase) => `${phase.fromMatchday}-${phase.toMatchday}`).join() === "36-36,37-38");
  const parsed = parseCup({ qualifiers: 1, length: "boh", seeds: ["a", "a", 3], out: { a: "x", b: 4 } });
  check("Impostazioni scritte male: tornano ai valori sensati", parsed.qualifiers === 8 && parsed.length === "one" && parsed.seeds.join() === "a" && JSON.stringify(parsed.out) === '{"b":4}' && parseCup({ qualifiers: 0 }).qualifiers === 0);

  // --- Il regolamento
  const text = buildOfficialRegulation("Lega", parseLeagueRules({ format: "hybrid", phases, cup: { qualifiers: 8 } }));
  check("Regolamento «A fasi»: giornate, qualificate, turni e chi passa", text.includes("giornate 13–35") && text.includes("prime **8**") && text.includes("| Quarti di finale | 36 |") && text.includes("| Finale | 38 |") && text.includes("**più fantapunti**") && text.includes("## 16. La coppa") && text.includes("A coppa iniziata non si cambiano"));
  const everyone = buildOfficialRegulation("Lega", parseLeagueRules({ format: "hybrid", phases, cup: { qualifiers: 0 } }));
  check("Regolamento con tutte in coppa", everyone.includes("**tutte** le squadre") && !everyone.includes("prime **0**"));
  check("Nelle altre leghe il regolamento non parla di coppa", [DEFAULT_LEAGUE_RULES, parseLeagueRules({ format: "h2h" })].every((rules) => !/coppa/i.test(buildOfficialRegulation("Lega", rules))));
}

// ---------------------------------------------------------------------------------------------
// Leghe simulate sul finto database, con le funzioni vere del sito.

const SEASON = "00000091-0000-4000-8000-000000000000";
const STARTERS = ["GK1", "DEF1", "DEF2", "DEF3", "DEF4", "MID1", "MID2", "MID3", "FWD1", "FWD2", "FWD3"];
const leagueUuid = (index: number) => `00000002-0000-4000-8000-${String(index).padStart(12, "0")}`;

type Plan = { label: string; teams: number; regular: "classic" | "h2h"; qualifiers: number; length: CupLength; regularWeeks: number };

const PLANS: Plan[] = [
  { label: "64 squadre, le prime 16, finale su due giornate", teams: 64, regular: "classic", qualifiers: 16, length: "final-two", regularWeeks: 6 },
  { label: "101 squadre, tutte in coppa", teams: 101, regular: "classic", qualifiers: 0, length: "one", regularWeeks: 5 },
  { label: "23 squadre a scontri diretti, le prime 12, due giornate a turno", teams: 23, regular: "h2h", qualifiers: 12, length: "two", regularWeeks: 6 },
  { label: "7 squadre, chieste 16", teams: 7, regular: "classic", qualifiers: 16, length: "one", regularWeeks: 4 },
];

const number = (value: number) => String(value).padStart(3, "0");
const teamId = (league: number, team: number) => `team-${league}-${number(team)}`;
const userId = (league: number, team: number) => `user-${league}-${number(team)}`;
const teamName = (team: number) => `Squadra ${number(team)}`;

function emptyTables(): Tables {
  return {
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 11, bonus_malus: {}, captain_modifier: [{ min_inclusive: 0, points: 0 }], double_captain_malus: false } }],
    seasons: [{ id: SEASON, code: "2026-27", status: "running", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    competitions: [{ id: "competition-1", code: "serie_a" }],
    competition_translations: [{ competition_id: "competition-1", locale: "it", name: "Serie A" }],
    gameweeks: [], private_leagues: [], private_league_members: [], fantasy_teams: [], profiles: [],
    players: [], player_registrations: [], roster_stints: [], lineups: [], lineup_slots: [], player_gameweek_stats: [],
    real_matches: [], team_gameweek_scores: [], lineup_player_scores: [], vote_imports: [], league_delegates: [],
    league_regulations: [], league_feed: [], league_badges: [], live_rank_snapshots: [], checkpoint_moves: [], roster_checkpoint_uses: [],
    user_notices: [], push_subscriptions: [], device_push_tokens: [], admin_audit_logs: [],
  };
}

/** Il voto che prendono tutti gli undici di una squadra in una giornata: pochi valori, così capitano pareggi. */
function votes(teams: number, weeks: number, seed: number) {
  const roll = random(seed);
  return Array.from({ length: teams }, () => Array.from({ length: weeks }, () => 5 + Math.floor(roll() * 9) / 4));
}

function seedLeague(tables: Tables, index: number, plan: Plan, weeks: number, table: number[][]) {
  const cupDays = weeks - plan.regularWeeks;
  tables.private_leagues.push({
    id: leagueUuid(index), name: plan.label, season_id: SEASON, owner_user_id: userId(index, 1), join_code: `COPPA00${index}`,
    settings: {
      format: "hybrid", defenseEnabled: false, captainEnabled: false, cleanSheetEnabled: false,
      phases: hybridPhases(plan.regular, 1, weeks, cupDays), cup: { qualifiers: plan.qualifiers, length: plan.length },
      h2h: { since: 1, frozen: [], gone: {} },
    },
    competition_format: "hybrid", start_matchday: 1, end_matchday: weeks, is_sandbox: false,
  });
  for (let team = 1; team <= plan.teams; team += 1) {
    const id = teamId(index, team);
    tables.private_league_members.push({ private_league_id: leagueUuid(index), fantasy_team_id: id });
    tables.fantasy_teams.push({ id, season_id: SEASON, user_id: userId(index, team), name: teamName(team), is_sandbox: false });
    tables.profiles.push({ id: userId(index, team), display_name: `utente_${index}_${team}`, platform_role: "member" });
    for (const short of STARTERS) {
      const player = `${id}-${short}`;
      tables.players.push({ id: player, full_name: player });
      tables.player_registrations.push({ id: `reg-${player}`, player_id: player, season_id: SEASON, role: short.slice(0, -1), club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
      tables.roster_stints.push({ id: `stint-${player}`, fantasy_team_id: id, player_id: player, active_from_gameweek: 1, active_until_gameweek: null });
    }
    for (let week = 1; week <= weeks; week += 1) {
      const gameweek = `gw-${week}`;
      const lineup = `lineup-${id}-${week}`;
      tables.lineups.push({ id: lineup, fantasy_team_id: id, gameweek_id: gameweek, origin: "user", status: "locked" } as Row);
      STARTERS.forEach((short, order) => {
        tables.lineup_slots.push({ lineup_id: lineup, player_id: `${id}-${short}`, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: order + 1 });
        tables.player_gameweek_stats.push({
          id: `stat-${id}-${short}-${gameweek}`, gameweek_id: gameweek, player_id: `${id}-${short}`, voto: table[team - 1][week - 1],
          goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0, postponed: false,
        });
      });
    }
  }
}

/** Un solo finto database per tutte le prove: il sito tiene lo stesso indirizzo, cambiano le righe. */
const fake = new FakeSupabase(emptyTables());

function load(tables: Tables) {
  for (const name of Object.keys(fake.tables)) delete fake.tables[name];
  Object.assign(fake.tables, tables);
}

/** Segna calcolate le giornate fino a `settled` e cominciate quelle fino a `started`. */
function clock(tables: Tables, settled: number, started = settled) {
  for (const week of tables.gameweeks) {
    const n = Number(week.number);
    week.status = n <= settled ? "final" : n <= started ? "locked" : "scheduled";
    week.deadline_at = n <= started ? new Date(Date.UTC(2026, 0, n, 14)).toISOString() : new Date(Date.UTC(2099, 0, n, 14)).toISOString();
  }
}

async function simulate(index: number, plan: Plan) {
  const cupDays = cupDaysFor(plan.qualifiers === 0 ? plan.teams : plan.qualifiers, plan.length);
  const weeks = plan.regularWeeks + cupDays;
  const first = plan.regularWeeks + 1;
  const table = votes(plan.teams, weeks, 7 + index);
  const tables = emptyTables();
  tables.gameweeks = Array.from({ length: weeks }, (_, at) => ({ id: `gw-${at + 1}`, season_id: SEASON, number: at + 1, status: "scheduled", deadline_at: "" }));
  seedLeague(tables, index, plan, weeks, table);
  load(tables);
  const name = (text: string) => `${plan.label} · ${text}`;
  const LEAGUE = leagueUuid(index);
  const owner = userId(index, 1);

  {
    const { loadCupView } = await import("../lib/server/cup-view");
    const { freezeStartedCups } = await import("../lib/server/cup-freeze");
    const { computeLeagueSnapshot } = await import("../lib/server/saved-standings");
    const { createAdminSupabase } = await import("../lib/supabase/admin");
    const view = () => loadCupView(owner, LEAGUE);
    const stored = () => parseLeagueRules(fake.tables.private_leagues[0].settings, "hybrid");

    // Il voto giusto di una squadra in una giornata, senza passare dal codice del sito.
    const vote = (id: string, matchday: number) => table[Number(id.slice(-3)) - 1][matchday - 1];
    // La classifica di regular season rifatta a mano.
    const ids = Array.from({ length: plan.teams }, (_, at) => teamId(index, at + 1));
    const sumOf = (id: string) => Array.from({ length: plan.regularWeeks }, (_, at) => vote(id, at + 1)).reduce((acc, value) => acc + value, 0);
    const matchPoints = new Map(ids.map((id) => [id, 0]));
    if (plan.regular === "h2h") {
      const rules = stored();
      for (let matchday = 1; matchday <= plan.regularWeeks; matchday += 1) {
        // Undici voti uguali: i fantapunti che diventano gol.
        const fantasy = new Map(ids.map((id) => [id, vote(id, matchday) * 11]));
        for (const [id, gained] of headToHeadPoints(ids, matchday, fantasy, rules.goalBands, rules.h2h)) matchPoints.set(id, matchPoints.get(id)! + gained);
      }
    }
    const ranked = [...ids].sort((left, right) => (plan.regular === "h2h" ? matchPoints.get(right)! - matchPoints.get(left)! : 0)
      || sumOf(right) - sumOf(left) || left.localeCompare(right));
    const size = cupSize(plan.qualifiers, plan.teams, cupDays);
    const expected = ranked.slice(0, size);
    const rounds = cupRoundCount(size);
    const namesOf = (list: string[]) => list.map((id) => teamName(Number(id.slice(-3)))).join();
    const seedsIn = (shown: Awaited<ReturnType<typeof view>>) => shown.rounds[0].matches
      .flatMap((match) => [match.home, match.away])
      .flatMap((side) => (side && side !== "tbd" ? [side] : []))
      .sort((left, right) => left.seed - right.seed)
      .map((side) => side.name)
      .join();

    clock(fake.tables, 0);
    const preview = await view();
    check(name("prima di giocare c'è la forma del tabellone"), preview.status === "preview" && preview.size === size && preview.rounds.length === rounds && !preview.locked && preview.champion === null, `${preview.status} ${preview.size}`);

    clock(fake.tables, plan.regularWeeks);
    const provisional = await view();
    check(name("a regular season finita il tabellone è ancora provvisorio"), provisional.status === "provisional" && !provisional.locked);
    check(name("le qualificate sono le prime della classifica"), seedsIn(provisional) === namesOf(expected), `${seedsIn(provisional).slice(0, 120)} / ${namesOf(expected).slice(0, 120)}`);
    check(name("senza coppa iniziata non si fissa niente"), await freezeStartedCups() === 0 && stored().cup.seeds.length === 0);
    const regularTable = async () => new Map((await computeLeagueSnapshot(createAdminSupabase(), LEAGUE))!.rows.map((row) => [row.fantasyTeamId, row.points]));
    const before = await regularTable();

    clock(fake.tables, plan.regularWeeks, first);
    check(name("alla chiusura delle formazioni il tabellone si fissa, una volta sola"), await freezeStartedCups() === 1 && await freezeStartedCups() === 0);
    check(name("le qualificate salvate sono quelle giuste, in ordine"), stored().cup.seeds.join() === expected.join(), stored().cup.seeds.slice(0, 5).join());

    clock(fake.tables, weeks);
    const done = await view();
    const saved = stored().cup.seeds;
    // Si ricostruisce il tabellone mostrato e lo si controlla contro i voti dati.
    const shownBracket: CupBracket = {
      rounds: done.rounds.map((round) => ({
        name: round.name,
        matchdays: round.matchdays,
        settled: round.settled,
        matches: round.matches.map((match) => {
          const slot = (side: typeof match.home): CupSlot => (side === null || side === "tbd" ? side : { seed: side.seed, teamId: side.teamId! });
          const winner = [match.home, match.away].map(slot).filter(isTeam).find((side) => side.seed === match.winnerSeed) ?? null;
          return { home: slot(match.home), away: slot(match.away), homeLegs: [], awayLegs: [], winner, reason: match.reason };
        }),
      })),
      champion: done.champion ? { seed: saved.indexOf(done.champion.teamId) + 1, teamId: done.champion.teamId } : null,
    };
    const wrong = audit(shownBracket, saved, vote);
    check(name("in ogni sfida passa chi ha fatto più punti, fino a un solo vincitore"), wrong.length === 0, wrong.slice(0, 3).join(" | "));
    check(name("le giornate della coppa si usano tutte"), done.rounds.flatMap((round) => round.matchdays).join() === Array.from({ length: cupDays }, (_, at) => first + at).join());
    const totals = done.rounds.flatMap((round) => round.matches.flatMap((match) => [match.home, match.away].flatMap((side) => (
      side && side !== "tbd" && side.total !== null
        ? [Math.round((side.total - round.matchdays.reduce((acc, matchday) => acc + vote(side.teamId!, matchday) * 11, 0)) / round.matchdays.length * 100) / 100]
        : []
    ))));
    check(name("i punti mostrati sono la somma delle giornate del turno"), totals.length > 0 && totals.every((offset) => offset === totals[0]), [...new Set(totals)].join());
    const after = await regularTable();
    check(name("la coppa non cambia la classifica della regular season"), ids.every((id) => before.get(id) === after.get(id)));
    check(name("il vincitore c'è"), done.champion !== null && done.status === "fixed" && done.locked);

    say(`\n=== ${plan.label}: ${size} in coppa, regular season 1–${plan.regularWeeks}, coppa ${first}–${weeks} ===`);
    for (const round of done.rounds) {
      const played = round.matches.filter((match) => match.reason !== "bye");
      const ties = played.filter((match) => match.reason === "ranking").length;
      say(`  ${round.name} (G${round.matchdays.join("+")}): ${played.length} sfide, ${round.matches.length - played.length} senza giocare, ${ties} decise dalla classifica`);
      for (const match of played.slice(0, 3)) {
        const side = (value: typeof match.home) => (value && value !== "tbd" ? `${value.seed}ª ${value.name} ${value.total}` : "—");
        say(`      ${side(match.home)}  –  ${side(match.away)}   → passa la ${match.winnerSeed}ª`);
      }
    }
    say(`  Vince la coppa: ${done.champion?.name}`);

    return { plan, LEAGUE, owner, saved, first, weeks, done, index };
  }
}

/** Uscite, ingressi, correzioni e modifiche delle regole a coppa iniziata. */
async function disturbances() {
  const plan = PLANS[2];
  const run = await simulate(2, plan);
  const { LEAGUE, owner, saved, first, weeks, index } = run;
  const name = (text: string) => `A coppa iniziata · ${text}`;
  {
    const { loadCupView } = await import("../lib/server/cup-view");
    const { joinLeague, removeParticipant, updateLeague } = await import("../lib/server/leagues");
    const { deleteOwnAccount } = await import("../lib/server/platform-users");
    const { loadHallOfFame } = await import("../lib/server/hall-of-fame");
    const settings = () => parseLeagueRules(fake.tables.private_leagues[0].settings, "hybrid");
    const winners = (view: Awaited<ReturnType<typeof loadCupView>>, upTo: number) => JSON.stringify(view.rounds.slice(0, upTo).map((round) => round.matches.map((match) => match.winnerSeed)));
    const refused = async (action: () => Promise<unknown>) => action().then(() => "", (error: Error) => error.message);

    // Primo turno calcolato, secondo in corso.
    const secondRound = run.done.rounds[1].matchdays[0];
    clock(fake.tables, secondRound - 1, secondRound);
    // Il tabellone torna da capo: si fissa di nuovo con la squadra che sta per uscire.
    const mid = await loadCupView(owner, LEAGUE);
    check(name("il turno in corso non ha ancora vincenti"), mid.rounds[0].settled && !mid.rounds[1].settled && mid.rounds[1].matches.every((match) => match.winnerSeed === null) && mid.champion === null);
    const champion = run.done.champion!.teamId;
    const leaving = champion === saved[0] ? saved[1] : champion;
    const leavingSeed = saved.indexOf(leaving) + 1;

    await removeParticipant(owner, LEAGUE, leaving);
    const gone = await loadCupView(owner, LEAGUE);
    check(name("chi esce lascia il posto all'avversaria"), settings().cup.out[leaving] === secondRound + 1 && winners(gone, 1) === winners(mid, 1), JSON.stringify(settings().cup.out));
    clock(fake.tables, weeks);
    const without = await loadCupView(owner, LEAGUE);
    const later = without.rounds.slice(1).flatMap((round) => round.matches.filter((match) => [match.home, match.away].some((side) => side && side !== "tbd" && side.teamId === leaving)));
    // Il secondo turno dura due giornate e la seconda non era cominciata: non lo finisce.
    check(name("chi è uscito non passa più"), later.length > 0 && later.every((match) => match.winnerSeed !== leavingSeed) && later[0].reason === "forfeit" && without.champion !== null && without.champion.teamId !== leaving, JSON.stringify(later.map((match) => match.reason)));
    check(name("le qualificate restano le stesse"), settings().cup.seeds.join() === saved.join());

    tablesNewcomer(fake.tables);
    const members = fake.tables.private_league_members.length;
    const door = await refused(() => joinLeague("user-nuovo", "nuovo@prova.test", `COPPA00${index}`));
    check(name("non si entra più nella lega"), door.includes("già iniziata") && fake.tables.private_league_members.length === members && settings().cup.seeds.join() === saved.join(), door);

    const rules = settings();
    const noMore = await refused(() => updateLeague(owner, LEAGUE, { rules: { cup: { ...rules.cup, qualifiers: 4 } } }));
    const noFormat = await refused(() => updateLeague(owner, LEAGUE, { rules: { format: "classic" } }));
    const noRange = await refused(() => updateLeague(owner, LEAGUE, { startMatchday: 1, endMatchday: weeks - 1 }));
    check(name("tabellone, formato e giornate non si cambiano più"), [noMore, noFormat, noRange].every((message) => message.includes("La coppa è già iniziata")), `${noMore} / ${noFormat} / ${noRange}`);
    await updateLeague(owner, LEAGUE, { name: "Coppa rinominata", startMatchday: 1, endMatchday: weeks, rules: { ...rules, cup: { ...rules.cup, seeds: ["intruso"], out: {} }, visibility: "public" } });
    check(name("il resto si salva, e il tabellone scritto dal server non si tocca"), settings().visibility === "public" && settings().cup.seeds.join() === saved.join() && settings().cup.out[leaving] === secondRound + 1);

    // Cancellazione dell'account di chi aveva già giocato il primo turno.
    const loser = without.rounds[0].matches.flatMap((match) => [match.home, match.away].filter((side) => side && side !== "tbd" && match.reason !== "bye" && side.seed !== match.winnerSeed))[0];
    if (!loser || loser === "tbd") throw new Error("nessuna eliminata al primo turno");
    const loserTeam = loser.teamId!;
    const loserUser = fake.tables.fantasy_teams.find((team) => team.id === loserTeam)!.user_id as string;
    await deleteOwnAccount(loserUser).catch(() => undefined);
    const erased = await loadCupView(owner, LEAGUE);
    const kept = erased.rounds[0].matches.flatMap((match) => [match.home, match.away]).find((side) => side && side !== "tbd" && side.teamId === loserTeam);
    check(name("account cancellato: resta il risultato, sparisce il nome"), !fake.tables.fantasy_teams.some((team) => team.id === loserTeam)
      && winners(erased, 1) === winners(without, 1) && Boolean(kept && kept !== "tbd" && kept.name === "Squadra eliminata" && kept.total === loser.total), JSON.stringify(kept));

    fake.tables.seasons[0].status = "closed";
    const hall = await loadHallOfFame({ seasonId: SEASON });
    const archive = hall.seasons[0]?.leagues[0];
    check(name("l'Albo d'oro dice chi ha vinto la coppa"), Boolean(erased.champion && archive?.cup?.winner?.startsWith(erased.champion.name)), JSON.stringify(archive?.cup));
    fake.tables.seasons[0].status = "running";

    const { loadScoreAudit } = await import("../lib/server/score-audit");
    const survivor = erased.champion!.teamId;
    const inCup = await loadScoreAudit(owner, LEAGUE, `gw-${first}`, survivor, "member");
    const inSeason = await loadScoreAudit(owner, LEAGUE, `gw-${first - 1}`, survivor, "member");
    check(name("nel dettaglio di una giornata di coppa non compare uno scontro diretto"), inCup.result.fixture.kind === "sum" && inCup.result.fixture.note.includes("coppa") && !inCup.result.goalConversion.applied && inSeason.result.fixture.kind !== "sum", `${inCup.result.fixture.kind} ${inSeason.result.fixture.kind}`);

    check(name("durante la coppa le giornate non contano in classifica"), weekScoreMode(settings(), first) === "knockout" && weekScoreMode(settings(), first - 1) === "head_to_head");
  }
}

function tablesNewcomer(tables: Tables) {
  tables.profiles.push({ id: "user-nuovo", display_name: "utente_nuovo", platform_role: "member" });
}

const NEXT = 5;

/** Il database di una stagione di 38 giornate, con le prime quattro già giocate. */
function season() {
  const tables = emptyTables();
  tables.gameweeks = Array.from({ length: 38 }, (_, at) => ({ id: `gw-${at + 1}`, season_id: SEASON, number: at + 1, status: "scheduled", deadline_at: "" }));
  tables.profiles = [];
  clock(tables, NEXT - 1);
  return tables;
}

/** Le formazioni di una squadra appena iscritta, con gli stessi voti per gli undici. */
function field(teamId: string, votesByWeek: number[]) {
  for (const short of STARTERS) {
    const player = `${teamId}-${short}`;
    fake.tables.players.push({ id: player, full_name: player });
    fake.tables.player_registrations.push({ id: `reg-${player}`, player_id: player, season_id: SEASON, role: short.slice(0, -1), club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
    fake.tables.roster_stints.push({ id: `stint-${player}`, fantasy_team_id: teamId, player_id: player, active_from_gameweek: NEXT, active_until_gameweek: null });
  }
  votesByWeek.forEach((vote, at) => {
    const week = NEXT + at;
    const lineup = `lineup-${teamId}-${week}`;
    fake.tables.lineups.push({ id: lineup, fantasy_team_id: teamId, gameweek_id: `gw-${week}`, origin: "user", status: "locked" } as Row);
    STARTERS.forEach((short, order) => {
      fake.tables.lineup_slots.push({ lineup_id: lineup, player_id: `${teamId}-${short}`, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: order + 1 });
      fake.tables.player_gameweek_stats.push({
        id: `stat-${teamId}-${short}-${week}`, gameweek_id: `gw-${week}`, player_id: `${teamId}-${short}`, voto: vote,
        goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0, postponed: false,
      });
    });
  });
}

/** Il corpo che il modulo «Crea una lega» manda al server, per ogni modalità. */
function formBody(mode: "classic" | "h2h" | "hybrid" | "knockout", patch: Partial<LeagueRules> = {}, options: { start?: number; end?: number; length?: CupLength; teams?: number; regular?: "classic" | "h2h" } = {}) {
  const start = options.start ?? NEXT;
  const end = options.end ?? 38;
  const format = mode === "knockout" ? "hybrid" : mode;
  const cup = { ...DEFAULT_LEAGUE_RULES.cup, qualifiers: 4, length: options.length ?? ("one" as CupLength) };
  const teams = options.teams ?? 8;
  const phases: LeaguePhase[] = mode === "knockout"
    ? directCupPhases(cup, start, teams, 38)
    : mode === "hybrid" ? hybridPhases(options.regular ?? "classic", start, end, cupDaysFor(4, cup.length)) : defaultPhases(format, start, end);
  const rules = { ...DEFAULT_LEAGUE_RULES, format, ranking: format === "h2h" ? "head_to_head" : "sum", defenseEnabled: false, captainEnabled: false, cleanSheetEnabled: false, cup, ...patch, phases } as LeagueRules;
  // Come arriva al server: passato per il testo.
  return JSON.parse(JSON.stringify({ rules, startMatchday: start, endMatchday: mode === "knockout" ? phases[0].toMatchday : end })) as { rules: LeagueRules; startMatchday: number; endMatchday: number };
}

/** La creazione di ogni modalità, con la funzione vera del sito, e le richieste sbagliate. */
async function creation() {
  load(season());
  const { createLeague, joinLeague, updateLeague, removeParticipant } = await import("../lib/server/leagues");
  const { loadCupView } = await import("../lib/server/cup-view");
  const { loadRegulation } = await import("../lib/server/regulation");
  const { freezeStartedCups } = await import("../lib/server/cup-freeze");
  const { loadHallOfFame } = await import("../lib/server/hall-of-fame");
  const name = (text: string) => `Creazione · ${text}`;
  let users = 0;
  const newUser = () => { users += 1; return `utente-${String(users).padStart(3, "0")}`; };
  const tidy = () => { for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false; };
  const row = (id: string) => fake.tables.private_leagues.find((league) => league.id === id)!;
  const rulesOf = (id: string) => parseLeagueRules(row(id).settings, row(id).competition_format);
  const range = (id: string) => `${row(id).start_matchday}-${row(id).end_matchday}`;
  const phasesOf = (id: string) => rulesOf(id).phases.map((phase) => `${phase.kind}:${phase.fromMatchday}-${phase.toMatchday}`).join();
  const refused = async (action: () => Promise<unknown>) => action().then(() => "", (error: Error) => error.message);
  const create = async (body: ReturnType<typeof formBody>, label = "Lega nuova") => {
    const owner = newUser();
    const league = await createLeague(owner, `${owner}@prova.test`, label, body.rules, { startMatchday: body.startMatchday, endMatchday: body.endMatchday });
    tidy();
    return { owner, id: league.id, code: league.joinCode, teamId: String(league.teamId ?? "") };
  };
  const join = async (code: string) => {
    const user = newUser();
    const joined = await joinLeague(user, `${user}@prova.test`, code);
    tidy();
    return { user, teamId: String(joined.teamId) };
  };

  // --- Ogni modalità si crea senza errori e resta come scelta
  for (const [label, body, mode, expected] of [
    ["tutti contro tutti", formBody("classic"), "classic", `regular:1-38`],
    ["1 contro 1", formBody("h2h"), "h2h", `regular:1-38`],
    ["a fasi, tutti contro tutti", formBody("hybrid"), "hybrid", "regular:5-36,knockout:37-38"],
    ["a fasi, 1 contro 1, due giornate a turno", formBody("hybrid", {}, { regular: "h2h", length: "two", end: 30 }), "hybrid", "regular:5-26,knockout:27-30"],
    ["a numero chiuso", formBody("hybrid", { enrollment: "closed", maxMembers: 12 }), "hybrid", "regular:5-36,knockout:37-38"],
    ["a fasi con le giornate minime", formBody("hybrid", {}, { start: 37 }), "hybrid", "regular:37-37,knockout:38-38"],
    ["eliminazione diretta", formBody("knockout"), "knockout", "knockout:5-5"],
    ["eliminazione diretta all'ultima giornata", formBody("knockout", {}, { start: 38, teams: 2 }), "knockout", "knockout:38-38"],
  ] as const) {
    try {
      const made = await create(body);
      const rules = rulesOf(made.id);
      const members = fake.tables.private_league_members.filter((item) => item.private_league_id === made.id).length;
      const view = await loadCupView(made.owner, made.id);
      const book = await loadRegulation(made.owner, made.id);
      check(name(`${label}: si crea, con le sue giornate`), gameModeOf(rules) === mode && phasesOf(made.id) === expected && members === 1
        && rules.cup.seeds.length === 0 && (mode === "classic" || mode === "h2h" ? view.status === "off" : view.status === "off" || view.status === "preview")
        && book.markdown.length > 500, `${gameModeOf(rules)} ${phasesOf(made.id)} ${range(made.id)} ${view.status}`);
    } catch (error) {
      check(name(`${label}: si crea, con le sue giornate`), false, error instanceof Error ? error.message : String(error));
    }
  }

  // --- Le richieste sbagliate si fermano con un messaggio chiaro e non lasciano leghe a metà
  const before = fake.tables.private_leagues.length;
  const bad = [
    ["a fasi con una sola giornata", await refused(() => create(formBody("hybrid", {}, { start: 38 }))), "almeno due giornate"],
    ["nome di una lettera", await refused(() => create(formBody("knockout"), "a")), "tra 2 e 40"],
    ["nome troppo lungo", await refused(() => create(formBody("knockout"), "x".repeat(41))), "tra 2 e 40"],
    ["giornata già chiusa", await refused(() => create(formBody("knockout", {}, { start: 3 }))), "già chiusa"],
    ["troppi posti per le giornate rimaste", await refused(() => create(formBody("knockout", { enrollment: "closed", maxMembers: 12 }, { start: 36 }))), "8 squadre al massimo"],
  ] as const;
  check(name("le richieste sbagliate si rifiutano e non lasciano niente"), bad.every(([, message, expected]) => message.includes(expected)) && fake.tables.private_leagues.length === before,
    bad.map(([label, message]) => `${label}: ${message}`).join(" | "));

  // --- Eliminazione diretta, dall'inizio alla fine, con 11 squadre (dispari)
  const cup = await create(formBody("knockout"), "Diretta a undici");
  const teams = [{ user: cup.owner, teamId: fake.tables.private_league_members.find((item) => item.private_league_id === cup.id)!.fantasy_team_id as string }];
  const ends: string[] = [];
  for (let at = 2; at <= 11; at += 1) {
    teams.push(await join(cup.code));
    ends.push(range(cup.id));
  }
  check(name("a ogni ingresso la finale si sposta quanto serve"), ends.join() === "5-5,5-6,5-6,5-7,5-7,5-7,5-7,5-8,5-8,5-8", ends.join());
  await removeParticipant(cup.owner, cup.id, teams[10].teamId);
  await removeParticipant(cup.owner, cup.id, teams[9].teamId);
  await removeParticipant(cup.owner, cup.id, teams[8].teamId);
  const shrunk = range(cup.id);
  const back = [await join(cup.code), await join(cup.code), await join(cup.code)];
  teams.splice(8, 3, ...back);
  check(name("se escono delle squadre la finale si avvicina, e torna se rientrano"), shrunk === "5-7" && range(cup.id) === "5-8", `${shrunk} ${range(cup.id)}`);
  const shape = await loadCupView(cup.owner, cup.id);
  const opening = shape.rounds[0].matches;
  check(name("prima del via si vede la forma del tabellone, non il sorteggio"), shape.status === "preview" && shape.direct && !shape.locked && shape.size === 11
    && opening.filter((match) => match.reason === "bye").length === 5 && opening.filter((match) => match.reason !== "bye").length === 3
    && opening.every((match) => [match.home, match.away].every((side) => !side || side === "tbd" || (side.teamId === null && side.name === "Da sorteggiare"))), `${shape.status} ${shape.size}`);

  await updateLeague(cup.owner, cup.id, { rules: { cup: { ...rulesOf(cup.id).cup, length: "two" } } });
  const double = range(cup.id);
  await updateLeague(cup.owner, cup.id, { startMatchday: NEXT, endMatchday: 38, rules: { format: "classic", phases: defaultPhases("classic") } });
  const classic = `${gameModeOf(rulesOf(cup.id))} ${range(cup.id)}`;
  await updateLeague(cup.owner, cup.id, { startMatchday: NEXT, endMatchday: 38, rules: { format: "hybrid", phases: directCupPhases({ length: "one" }, NEXT, 11, 38), cup: { ...rulesOf(cup.id).cup, length: "one" } } });
  check(name("prima del via si cambiano durata e modalità"), double === "5-12" && classic === "classic 5-38" && gameModeOf(rulesOf(cup.id)) === "knockout" && range(cup.id) === "5-8", `${double} / ${classic} / ${range(cup.id)}`);

  // Voti a pochi valori: capitano pareggi. Le prime due squadre fanno sempre gli stessi punti.
  const roll = random(41);
  const marks = new Map(teams.map((team, at) => [team.teamId, Array.from({ length: 4 }, () => (at < 2 ? 6.5 : 5.5 + Math.floor(roll() * 5) / 4))]));
  for (const [teamId, votesOfTeam] of marks) field(teamId, votesOfTeam);
  clock(fake.tables, NEXT - 1, NEXT);
  const late = await refused(() => join(cup.code));
  const frozen = await freezeStartedCups();
  const seeds = rulesOf(cup.id).cup.seeds;
  check(name("alla chiusura delle formazioni si sorteggia e non si entra più"), late.includes("già iniziata") && frozen >= 1
    && seeds.join() === drawTeams(cup.id, teams.map((team) => team.teamId)).join() && range(cup.id) === "5-8", `${late} ${frozen} ${seeds.length} ${range(cup.id)}`);
  const locked = await refused(() => updateLeague(cup.owner, cup.id, { rules: { cup: { ...rulesOf(cup.id).cup, length: "two" } } }));
  await updateLeague(cup.owner, cup.id, { name: "Diretta rinominata", startMatchday: NEXT, endMatchday: 8, rules: rulesOf(cup.id) });
  check(name("a coppa iniziata si salva il resto ma non il tabellone"), locked.includes("già iniziata") && row(cup.id).name === "Diretta rinominata" && range(cup.id) === "5-8" && rulesOf(cup.id).cup.seeds.join() === seeds.join(), `${locked} ${range(cup.id)}`);

  clock(fake.tables, 8);
  const final = await loadCupView(cup.owner, cup.id);
  const rebuilt = buildCupBracket({ seeds, from: 5, to: 8, drawn: true, isSettled: () => true, pointsOf: (teamId, matchday) => marks.get(teamId)![matchday - NEXT] * 11 });
  const wrong = audit(rebuilt, seeds, (teamId, matchday) => marks.get(teamId)![matchday - NEXT] * 11, true);
  const sameWinners = final.rounds.every((round, at) => round.matches.every((match, index) => match.winnerSeed === rebuilt.rounds[at].matches[index].winner?.seed));
  check(name("11 squadre: preliminare, quarti, semifinali, finale e un vincitore"), final.rounds.map((round) => round.name).join() === "Turno preliminare,Quarti di finale,Semifinali,Finale"
    && wrong.length === 0 && sameWinners && final.champion?.teamId === rebuilt.champion?.teamId, `${wrong[0] ?? ""} ${final.rounds.map((round) => round.name).join()}`);
  say(`\n=== Eliminazione diretta, 11 squadre, giornate 5–8 ===`);
  for (const round of final.rounds) {
    say(`  ${round.name} (G${round.matchdays.join("+")}): ${round.matches.filter((match) => match.reason !== "bye").length} sfide, ${round.matches.filter((match) => match.reason === "bye").length} senza giocare, ${round.matches.filter((match) => match.reason === "previous" || match.reason === "draw").length} decise a parità`);
  }
  say(`  Vince la coppa: ${final.champion?.name}`);
  fake.tables.seasons[0].status = "closed";
  const hall = await loadHallOfFame({ seasonId: SEASON, search: "Diretta rinominata" });
  const archive = hall.seasons[0]?.leagues.find((league) => league.leagueId === cup.id);
  const sides = final.rounds.flatMap((round) => round.matches.flatMap((match) => [match.home, match.away]));
  check(name("squadre con lo stesso nome si distinguono dalla persona"), sides.every((side) => !side || side === "tbd" || side.person.length > 0) && new Set(sides.flatMap((side) => (side && side !== "tbd" ? [side.person] : []))).size === 11);
  check(name("l'Albo d'oro mostra vincitore e finalista, senza podio a zero"), Boolean(archive?.cup?.direct && final.champion && archive.cup.winner === `${final.champion.name} · ${final.champion.person}` && archive.cup.runnerUp && archive.cup.runnerUp !== archive.cup.winner && archive.podium.length === 0), JSON.stringify(archive?.cup));
  fake.tables.seasons[0].status = "running";

  // --- Alla chiusura c'è una sola squadra: la coppa non parte e si può spostare
  clock(fake.tables, NEXT - 1);
  const alone = await create(formBody("knockout"));
  clock(fake.tables, NEXT - 1, NEXT);
  await freezeStartedCups();
  const empty = await loadCupView(alone.owner, alone.id);
  const shut = await refused(() => join(alone.code));
  check(name("con una squadra sola la coppa non parte"), empty.status === "off" && empty.direct && !empty.locked && rulesOf(alone.id).cup.seeds.length === 0 && shut.includes("già iniziata"), `${empty.status} ${shut}`);
  await updateLeague(alone.owner, alone.id, { startMatchday: NEXT + 2, endMatchday: 38, rules: rulesOf(alone.id) });
  await join(alone.code);
  check(name("l'admin sposta l'inizio e si può entrare di nuovo"), range(alone.id) === "7-7", range(alone.id));

  // --- Posti limitati dal calendario
  clock(fake.tables, NEXT - 1);
  const tight = await create(formBody("knockout", {}, { start: 37, teams: 4 }));
  for (let at = 2; at <= 4; at += 1) await join(tight.code);
  const full = await refused(() => join(tight.code));
  check(name("vicino alla fine entrano solo le squadre che possono giocare"), full.includes("4 squadre al massimo") && range(tight.id) === "37-38", `${full} ${range(tight.id)}`);
  const seatsOver = await refused(() => updateLeague(tight.owner, tight.id, { rules: { enrollment: "closed", maxMembers: 6 } }));
  check(name("non si possono aprire più posti di quanti il calendario ne permetta"), seatsOver.includes("4 squadre al massimo"), seatsOver);
}

/** Prima della coppa le regole si cambiano; dopo l'inizio della stagione non si torna indietro. */
async function beforeTheCup() {
  const plan = PLANS[3];
  const tables = emptyTables();
  const weeks = 7;
  tables.gameweeks = Array.from({ length: weeks }, (_, at) => ({ id: `gw-${at + 1}`, season_id: SEASON, number: at + 1, status: "scheduled", deadline_at: "" }));
  seedLeague(tables, 5, plan, weeks, votes(plan.teams, weeks, 3));
  load(tables);
  const LEAGUE = leagueUuid(5);
  const owner = userId(5, 1);
  const name = (text: string) => `Prima della coppa · ${text}`;
  {
    const { updateLeague, removeParticipant } = await import("../lib/server/leagues");
    const { loadCupView } = await import("../lib/server/cup-view");
    const settings = () => parseLeagueRules(fake.tables.private_leagues[0].settings, "hybrid");
    const shape = () => settings().phases.map((phase) => `${phase.fromMatchday}-${phase.toMatchday}`).join();
    const refused = async (action: () => Promise<unknown>) => action().then(() => "", (error: Error) => error.message);
    clock(fake.tables, 2);
    await updateLeague(owner, LEAGUE, { rules: { phases: hybridPhases("classic", 1, weeks, 2), cup: { ...settings().cup, qualifiers: 4 } } });
    check(name("si cambia il tabellone e la coppa prende le ultime giornate"), shape() === "1-5,6-7" && settings().cup.qualifiers === 4, shape());
    await updateLeague(owner, LEAGUE, { startMatchday: 1, endMatchday: 6 });
    check(name("cambiando l'ultima giornata la coppa si sposta con lei"), shape() === "1-4,5-6", shape());
    const late = await refused(() => updateLeague(owner, LEAGUE, { rules: { phases: hybridPhases("classic", 1, 6, 5) } }));
    check(name("una modifica rifiutata non cambia niente"), shape() === "1-4,5-6", shape());
    check(name("la coppa non può partire da una giornata già giocata"), late.includes("non ancora cominciata") && late.includes("la 3"), late);
    await removeParticipant(owner, LEAGUE, teamId(5, 7));
    const view = await loadCupView(owner, LEAGUE);
    check(name("chi esce prima non è nel tabellone"), view.status === "provisional" && view.size === 4 && settings().cup.seeds.length === 0 && Object.keys(settings().cup.out).length === 0
      && view.rounds.every((round) => round.matches.every((match) => [match.home, match.away].every((side) => !side || side === "tbd" || side.teamId !== teamId(5, 7)))), JSON.stringify([view.status, view.size, settings().cup]));
  }
}

async function main() {
  pureChecks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = await fake.start();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) delete process.env[name];
  for (const index of [0, 1, 3]) await simulate(index, PLANS[index]);
  await disturbances();
  await beforeTheCup();
  await creation();
  await fake.stop();
}

main().then(() => {
  console.log(`${failures.length === 0 ? "PASSED" : "FAILED"} ${total - failures.length}/${total}`);
  for (const failure of failures) console.log(`- ${failure}`);
  process.exit(failures.length === 0 ? 0 : 1);
}).catch((error: unknown) => {
  console.log(`- ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  console.log("FAILED 0/1");
  process.exit(1);
});
