// Simulazione di Player Survivor: tanti tornei interi su un finto database, controllati da un
// "oracolo" scritto da zero dalle regole dell'utente (non usa lib/player-survivor/rules.ts).
//
//   npx tsx scripts/sim-player-survivor.ts --from 0 --count 250
//
// Usa il vero codice del gioco (service, read, pitch, schermate) con un finto Supabase e una finta PitchAPI.
// Non tocca il database vero né la rete.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { pathToFileURL } from "node:url";
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";

(globalThis as unknown as { React: typeof React }).React = React;

type Role = "DEF" | "MID" | "FWD";
type Rand = () => number;
const ROLE_LIST: Role[] = ["DEF", "MID", "FWD"];
const SLOT_ROLE: Record<number, Role> = { 1: "DEF", 2: "MID", 3: "FWD", 4: "MID" };
const DAY = 86_400_000;
const SEASON = "s1";
const NC = 20;

function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: Rand, list: T[]) => list[Math.floor(r() * list.length)];
const between = (r: Rand, low: number, high: number) => low + Math.floor(r() * (high - low + 1));
function shuffle<T>(r: Rand, list: T[]) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class SimAbort extends Error {}
const failures: { seed: number; turn: number; what: string }[] = [];
let currentSeed = 0;
let currentTurn = 0;
function ok(condition: unknown, what: string): asserts condition {
  if (condition) return;
  failures.push({ seed: currentSeed, turn: currentTurn, what });
  throw new SimAbort(what);
}
let checks = 0;
const check = (condition: unknown, what: string) => {
  checks += 1;
  ok(condition, what);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const eq = (got: unknown, want: unknown, what: string) => check(same(got, want), `${what}: ottenuto ${JSON.stringify(got)}, atteso ${JSON.stringify(want)}`);

// ---------------------------------------------------------------- mondo finto

type SimPlayer = { id: string; listed: string; api: string; role: Role; twin: boolean; windows: { club: number; from: number; to: number | null }[] };
type SimMatch = { id: string; week: number; home: number; away: number; row: Row };
type World = { weeks: number; players: SimPlayer[]; matches: SimMatch[]; users: { id: string; name: string }[] };

const FIRST = ["Marco", "Luca", "Andrea", "Matteo", "Paolo", "Giorgio", "Simone", "Davide", "Nicolo", "Federico", "Stefano", "Riccardo", "Alessio", "Tommaso", "Daniele"];
const BASE = ["Rossi", "Bianchi", "Verdi", "Neri", "Gallo", "Conti", "Greco", "Mancini", "Costa", "Fabbri", "Moretti", "Barbieri", "Lombardi", "Ferrara", "Serra", "Rinaldi", "Caruso", "Leone", "Longo", "Sala"];
const NAMES = ["Anna", "Bruno", "Carla", "Dario", "Elisa", "Fabio", "Giulia", "Hugo", "Irene", "Jacopo", "Katia", "Luigi", "Marta", "Nino", "Olga", "Piero", "Quirino", "Rita", "Sergio", "Tina", "Ugo", "Vera", "Walter", "Åsa", "Zoe"];

function accent(r: Rand, surname: string) {
  if (r() > 0.25) return surname;
  return surname.replace("o", "ö").replace("a", "á").replace("e", "é").replace("u", "ü");
}

function fixtures() {
  // Girone all'italiana a 20 squadre (metodo del cerchio): ogni coppia, con casa e trasferta, una volta sola.
  const teams = Array.from({ length: NC }, (_, i) => i);
  const rounds: [number, number][][] = [];
  for (let round = 0; round < NC - 1; round += 1) {
    const list: [number, number][] = [];
    for (let j = 0; j < NC / 2; j += 1) {
      const a = teams[j];
      const b = teams[NC - 1 - j];
      list.push((round + j) % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(list);
    teams.splice(1, 0, teams.pop()!);
  }
  return [...rounds, ...rounds.map((round) => round.map(([a, b]) => [b, a] as [number, number]))];
}

function buildWorld(r: Rand, tables: Tables, entrants: number): World {
  for (const key of Object.keys(tables)) tables[key].length = 0;
  const weeks = between(r, 6, 38);
  const base = Date.now() + 30 * DAY;
  tables.seasons.push({ id: SEASON, code: "2026-27", status: "active", is_sandbox: false, starts_on: "2026-08-01" });
  for (let i = 0; i < NC; i += 1) {
    tables.clubs.push({ id: `c${i}`, code: `club${i}` });
    tables.season_clubs.push({ season_id: SEASON, club_id: `c${i}` });
    tables.club_translations.push({ club_id: `c${i}`, locale: "it", name: `Club${i}`, short_name: `C${i}` });
  }
  const matches: SimMatch[] = [];
  fixtures().slice(0, weeks).forEach((round, index) => {
    const week = index + 1;
    tables.gameweeks.push({ id: `w${week}`, season_id: SEASON, number: week, deadline_at: new Date(base + week * 7 * DAY).toISOString() });
    // Qualche squadra resta senza partita (settimana di recupero o turno saltato).
    const skip = r() < 0.15 ? new Set(shuffle(r, round.map((_, k) => k)).slice(0, between(r, 1, 2))) : new Set<number>();
    round.forEach(([home, away], j) => {
      if (skip.has(j)) return;
      const row: Row = { id: `m${week}-${j}`, gameweek_id: `w${week}`, home_club_id: `c${home}`, away_club_id: `c${away}`, kickoff_at: new Date(base + week * 7 * DAY + j * 3 * 3_600_000).toISOString(), status: "scheduled", home_goals: null, away_goals: null, postponed: false, hold_status: "none" };
      tables.real_matches.push(row);
      matches.push({ id: String(row.id), week, home, away, row });
    });
  });

  const players: SimPlayer[] = [];
  let serial = 0;
  const add = (club: number, role: Role, twinOf?: SimPlayer) => {
    serial += 1;
    const first = pick(r, FIRST);
    const surname = twinOf ? twinOf.listed.split(" ")[0] : `${pick(r, BASE)}${serial}`;
    const initial = twinOf ? twinOf.listed.split(" ")[1] : `${first[0]}.`;
    const noInitial = !twinOf && r() < 0.2;
    const player: SimPlayer = {
      id: `${role}-${club}-${serial}`,
      listed: noInitial ? surname : `${surname} ${initial}`,
      api: twinOf ? twinOf.api.replace(/ .*/, ` ${accent(r, surname)}`) : `${first} ${accent(r, surname)}`,
      role,
      twin: Boolean(twinOf),
      windows: [{ club, from: 1, to: null }],
    };
    if (twinOf) {
      // Il gemello ha lo stesso nome e la stessa iniziale: la fonte non si distingue.
      player.listed = twinOf.listed;
      player.api = `${twinOf.api.split(" ")[0]} ${twinOf.api.split(" ").slice(1).join(" ")}`;
      twinOf.twin = true;
    }
    players.push(player);
    return player;
  };
  for (let club = 0; club < NC; club += 1) {
    for (const [role, count] of [["DEF", 4], ["MID", 4], ["FWD", 3]] as [Role, number][]) {
      for (let i = 0; i < count; i += 1) {
        const made = add(club, role);
        if (i === 0 && r() < 0.06) add(club, role, made);
      }
    }
  }
  // Qualche trasferimento a metà stagione.
  for (const player of shuffle(r, players.filter((item) => !item.twin)).slice(0, 8)) {
    const when = between(r, 2, Math.max(2, weeks - 1));
    let to = between(r, 0, NC - 1);
    if (`c${to}` === `c${player.windows[0].club}`) to = (to + 1) % NC;
    player.windows[0].to = when;
    player.windows.push({ club: to, from: when + 1, to: null });
  }
  for (const player of players) {
    tables.players.push({ id: player.id, full_name: player.listed });
    player.windows.forEach((window, index) => tables.player_registrations.push({ id: `r-${player.id}-${index}`, season_id: SEASON, player_id: player.id, club_id: `c${window.club}`, role: player.role, effective_from_gameweek: window.from, effective_to_gameweek: window.to }));
  }
  // I portieri esistono nel listone ma non si possono mai scegliere.
  for (let club = 0; club < NC; club += 1) {
    tables.players.push({ id: `GK-${club}`, full_name: `Portiere${club} P.` });
    tables.player_registrations.push({ id: `r-GK-${club}`, season_id: SEASON, player_id: `GK-${club}`, club_id: `c${club}`, role: "GK", effective_from_gameweek: 1, effective_to_gameweek: null });
  }
  const users = Array.from({ length: entrants + 3 }, (_, i) => ({ id: `u${i}`, name: i % 9 === 4 ? "" : `${pick(r, NAMES)} ${i}` }));
  for (const user of users) tables.profiles.push({ id: user.id, display_name: user.name || null });
  return { weeks, players, matches, users };
}

const windowOf = (player: SimPlayer, week: number) => player.windows.find((item) => item.from <= week && (item.to === null || item.to >= week)) ?? null;
const matchOfClub = (world: World, week: number, club: number) => world.matches.find((match) => match.week === week && (match.home === club || match.away === club)) ?? null;
const isHeld = (match: SimMatch) => Boolean(match.row.postponed) || match.row.hold_status === "postponed" || match.row.hold_status === "suspended";
const playingMatch = (world: World, week: number, club: number) => {
  const match = matchOfClub(world, week, club);
  return match && !isHeld(match) ? match : null;
};

// ---------------------------------------------------------------- finta PitchAPI

type Truth = { goals: number; cards: number; saved: number; blocked: number; own: number; appeared: boolean };

function makeSource(world: World, weekNo: number, truth: Map<string, Truth>, flags: { unfinished: Set<string>; brokenScore: Set<string> }) {
  const byId = new Map(world.players.map((player) => [player.id, player]));
  const apiId = (id: string) => `api-${id}`;
  const squadOf = (match: SimMatch, club: number) => world.players.filter((player) => windowOf(player, weekNo)?.club === club && (truth.get(player.id)?.appeared ?? (player.twin || hash(player.id + weekNo) < 0.9)));
  const shotsOf = (match: SimMatch) => {
    const shots: Record<string, unknown>[] = [];
    for (const club of [match.home, match.away]) {
      for (const player of squadOf(match, club)) {
        const t = truth.get(player.id);
        if (!t) continue;
        for (let i = 0; i < t.goals; i += 1) shots.push({ player: { id: apiId(player.id) }, event_type: "Goal", is_on_target: true });
        for (let i = 0; i < t.saved; i += 1) shots.push({ player: { id: apiId(player.id) }, event_type: "AttemptSaved", is_on_target: true, is_blocked: false });
        for (let i = 0; i < t.blocked; i += 1) shots.push({ player: { id: apiId(player.id) }, event_type: "AttemptSaved", is_on_target: true, is_blocked: true });
        for (let i = 0; i < t.own; i += 1) shots.push({ player: { id: apiId(player.id) }, event_type: "Goal", is_on_target: true, is_own_goal: true });
      }
    }
    shots.push({ player: { id: "filler" }, event_type: "Miss", is_on_target: false });
    return shots;
  };
  return (async (path: string) => {
    if (path === "/v1/leagues") return { leagues: [{ id: "l1", name: "Serie A", country_code: "ITA" }, { id: "l2", name: "Serie A", country_code: "BRA" }] };
    if (path.startsWith("/v1/leagues/")) {
      return {
        matches: world.matches.filter((match) => match.week <= weekNo).map((match) => {
          const goals = shotsOf(match).filter((shot) => shot.event_type === "Goal").length;
          const finished = match.week < weekNo || !flags.unfinished.has(match.id);
          return { id: match.id, status: finished ? "finished" : "live", home_team: { id: `t${match.home}`, name: `Club${match.home}` }, away_team: { id: `t${match.away}`, name: `Club${match.away}` }, score_home: goals + (flags.brokenScore.has(match.id) ? 1 : 0), score_away: 0 };
        }),
      };
    }
    const id = path.split("/")[3];
    const match = world.matches.find((item) => item.id === id)!;
    if (path.endsWith("/shots")) return { periods: [{ shots: shotsOf(match).slice(0, 4) }, { shots: shotsOf(match).slice(4) }] };
    if (path.endsWith("/events")) {
      const events: Record<string, unknown>[] = [];
      for (const club of [match.home, match.away]) {
        for (const player of squadOf(match, club)) {
          const t = truth.get(player.id);
          for (let i = 0; i < (t?.cards ?? 0); i += 1) events.push({ event_type: i === 0 ? "yellowcard" : "redcard", player: { id: apiId(player.id) } });
        }
      }
      events.push({ event_type: "substitution", player: { id: "filler" } });
      return { events };
    }
    return [match.home, match.away].flatMap((club) => squadOf(match, club).map((player) => ({ player: { id: apiId(player.id), name: byId.get(player.id)!.api }, team_id: `t${club}` })));
  }) as never;
}

function hash(text: string) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

// ---------------------------------------------------------------- una simulazione

type Ent = { user: string; alive: boolean; out: number | null; burnt: Set<string>; prev: Record<number, boolean> | null; picks: { slot: number; id: string }[]; history: { number: number; picks: { id: string; hit: boolean }[] }[] };

const stats = {
  sims: 0, finishedBySingleWinner: 0, finishedByTie: 0, finishedBySeasonEnd: 0, turns: 0, picksSaved: 0, rejectedAttempts: 0, fourthEarned: 0, fourthChained: 0,
  forcedSettles: 0, autoTurns: 0, manualTurns: 0, heldAfterPick: 0, forgot: 0, soloEntrants: 0, htmlChecks: 0, pendingBlocks: 0, manualOverAuto: 0, realTournaments: 0, ghostHistoryRows: 0, testTournaments: 0, emptyTournaments: 0,
};

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

async function simulate(seed: number, fake: FakeSupabase, mods: Mods) {
  const { service, read, store, Game, Desk, rules } = mods;
  currentSeed = seed;
  currentTurn = 0;
  const r = rng(seed * 7919 + 13);
  const pickCount = r();
  const entrants = pickCount < 0.03 ? 1 : pickCount < 0.15 ? 2 : pickCount < 0.6 ? between(r, 3, 6) : pickCount < 0.9 ? between(r, 7, 15) : between(r, 16, 40);
  const world = buildWorld(r, fake.tables, entrants);
  const isTest = r() < 0.5;
  stats.sims += 1;
  if (isTest) stats.testTournaments += 1; else stats.realTournaments += 1;
  if (entrants === 1) stats.soloEntrants += 1;
  const superAdmin = isTest;
  const startMatchday = between(r, 1, Math.max(1, world.weeks - 2));
  const nameOfUser = (id: string) => world.users.find((user) => user.id === id)?.name || "Giocatore";

  // --- creazione e apertura
  for (const bad of [{ name: "  ", startMatchday: 1 }, { name: "x", startMatchday: 0 }, { name: "x", startMatchday: 39 }, { name: "x", startMatchday: 2.5 }]) {
    const message = await rejection(() => service.runAdminAction({ action: "create", name: bad.name, startMatchday: bad.startMatchday, isTest }));
    check(message, `creazione con dati sbagliati accettata: ${JSON.stringify(bad)}`);
  }
  const created = await service.runAdminAction({ action: "create", name: `Torneo ${seed}`, startMatchday, isTest });
  const tid = created.id!;
  eq(created.note, "Torneo creato in bozza.", "nota di creazione");
  eq((await service.playerScreen("u0", false, null)).view, null, "bozza visibile ai giocatori");
  check(await rejection(() => service.enter("u0", superAdmin, tid)), "iscrizione a un torneo in bozza accettata");
  check(await rejection(() => service.runAdminAction({ action: "lock", id: tid })), "chiusura di un torneo in bozza accettata");
  await service.runAdminAction({ action: "open", id: tid });
  check(await rejection(() => service.runAdminAction({ action: "open", id: tid })), "doppia apertura accettata");
  if (isTest) {
    eq((await service.playerScreen("u0", false, null)).view, null, "il torneo di prova è visibile a un utente normale");
    check(await rejection(() => service.enter("u0", false, tid)), "un utente normale è entrato in un torneo di prova");
  }
  if (r() < 0.25) {
    // Un secondo torneo aperto: ognuno si apre dal suo indirizzo.
    const other = await service.runAdminAction({ action: "create", name: "Altro", startMatchday: Math.min(world.weeks, startMatchday + 1), isTest });
    await service.runAdminAction({ action: "open", id: other.id! });
    const list = await service.playerScreen("u0", superAdmin, tid);
    eq(list.view?.id, tid, "con due tornei si apre quello richiesto");
    check(list.tournaments.length >= 2, "con due tornei la tendina li elenca");
  }

  const ents = new Map<string, Ent>();
  const users = world.users.slice(0, entrants);
  for (const user of users) {
    await service.enter(user.id, superAdmin, tid);
    if (r() < 0.2) await service.enter(user.id, superAdmin, tid); // doppio tocco
    ents.set(user.id, { user: user.id, alive: true, out: null, burnt: new Set(), prev: null, picks: [], history: [] });
  }
  eq(fake.tables.ps_entries.filter((row) => row.tournament_id === tid).length, entrants, "iscritti nel database (doppio tocco)");

  let week = startMatchday;
  let turnNo = 0;
  const burntRoleOf = (id: string) => world.players.find((player) => player.id === id)!.role;

  for (;;) {
    turnNo += 1;
    currentTurn = turnNo;
    stats.turns += 1;
    const alive = [...ents.values()].filter((ent) => ent.alive);
    const wk = week;
    const expectedPlaying = (player: SimPlayer) => {
      const win = windowOf(player, wk);
      return win ? playingMatch(world, wk, win.club) : null;
    };
    const fourthOf = (ent: Ent) => Boolean(ent.prev && ent.prev[1] && ent.prev[2] && ent.prev[3]);

    // --- vista e pool prima delle scelte
    for (const ent of alive) {
      const view = (await service.playerScreen(ent.user, superAdmin, tid)).view!;
      eq([view.turn?.number, view.turn?.matchday, view.turn?.closed, view.turn?.settled], [turnNo, wk, false, false], "turno in corso");
      eq([view.alive, view.entrants], [alive.length, entrants], "conteggio in gioco / iscritti");
      eq(view.me?.fourth, fourthOf(ent), "quarta scelta");
      eq(view.board, null, "le scelte degli altri si vedono prima della chiusura");
      const expectedPool = world.players.filter((player) => expectedPlaying(player) && !ent.burnt.has(player.id)).map((player) => player.id).sort();
      eq(view.pool.map((item) => item.id).sort(), expectedPool, "elenco dei calciatori scegliabili");
      for (const item of view.pool) {
        const player = world.players.find((p) => p.id === item.id)!;
        const club = windowOf(player, wk)!.club;
        const match = playingMatch(world, wk, club)!;
        check(item.role === player.role && item.club === `Club${club}` && item.name === player.listed, `scheda calciatore sbagliata: ${JSON.stringify(item)}`);
        check(item.match === `${match.home === club ? "in casa con" : "in trasferta a"} Club${match.home === club ? match.away : match.home}`, `partita sbagliata: ${item.match}`);
      }
      check(view.pool.every((item, index, list) => index === 0 || list[index - 1].name.localeCompare(item.name, "it") <= 0), "elenco non in ordine alfabetico");
    }

    // --- tentativi non validi
    const anyAlive = alive.length > 0;
    if (anyAlive) {
      const ent = pick(r, alive);
      const view = (await service.playerScreen(ent.user, superAdmin, tid)).view!;
      const byRole = (role: Role) => view.pool.filter((item) => item.role === role);
      const good = [1, 2, 3].map((slot) => ({ slot, playerId: byRole(SLOT_ROLE[slot])[0]?.id }));
      const attempts: { name: string; choices: { slot: number; playerId: string }[] }[] = [];
      if (good.every((item) => item.playerId)) {
        const g = good as { slot: number; playerId: string }[];
        if (!fourthOf(ent)) attempts.push({ name: "quattro scelte con la quarta non guadagnata", choices: [...g, { slot: 4, playerId: byRole("MID")[1].id }] });
        attempts.push({ name: "due scelte su tre", choices: g.slice(0, 2) });
        attempts.push({ name: "ruolo sbagliato", choices: [{ slot: 1, playerId: byRole("MID")[2].id }, g[1], g[2]] });
        attempts.push({ name: "stesso calciatore due volte", choices: [g[0], g[1], { slot: 3, playerId: g[0].playerId }] });
        attempts.push({ name: "calciatore inesistente", choices: [g[0], g[1], { slot: 3, playerId: "inesistente" }] });
        attempts.push({ name: "portiere", choices: [g[0], g[1], { slot: 3, playerId: `GK-${between(r, 0, NC - 1)}` }] });
        attempts.push({ name: "casella ripetuta", choices: [g[0], { slot: 1, playerId: g[1].playerId }, g[2]] });
        const idle = world.players.find((player) => player.role === "DEF" && !expectedPlaying(player) && windowOf(player, wk));
        if (idle) attempts.push({ name: "calciatore senza partita", choices: [{ slot: 1, playerId: idle.id }, g[1], g[2]] });
        const used = [...ent.burnt].find((id) => burntRoleOf(id) === "DEF");
        if (used) attempts.push({ name: "calciatore già usato", choices: [{ slot: 1, playerId: used }, g[1], g[2]] });
        if (fourthOf(ent)) attempts.push({ name: "quarta scelta mancante", choices: g });
      }
      if (r() < 0.35 && attempts.length) {
        const bad = pick(r, attempts);
        const before = JSON.stringify(fake.tables.ps_picks.filter((row) => row.turn_id === currentTurnId(fake, tid)).map((row) => row.id).sort());
        const message = await rejection(() => service.savePicks(ent.user, superAdmin, tid, bad.choices));
        check(message, `scelta non valida accettata (${bad.name})`);
        check(/[a-zà-ù]/i.test(message!) && !/undefined|PGRST|supabase/i.test(message!), `messaggio d'errore poco chiaro (${bad.name}): ${message}`);
        eq(JSON.stringify(fake.tables.ps_picks.filter((row) => row.turn_id === currentTurnId(fake, tid)).map((row) => row.id).sort()), before, `una scelta rifiutata ha cambiato il database (${bad.name})`);
        stats.rejectedAttempts += 1;
      }
    }
    // chi non è iscritto, o è fuori, non può scegliere
    const stranger = world.users[entrants];
    check(await rejection(() => service.savePicks(stranger.id, superAdmin, tid, [])), "chi non è iscritto ha salvato una scelta");
    const dead = [...ents.values()].find((ent) => !ent.alive);
    if (dead) {
      const message = await rejection(() => service.savePicks(dead.user, superAdmin, tid, []));
      check(message, "un eliminato ha salvato una scelta");
      const deadView = (await service.playerScreen(dead.user, superAdmin, tid)).view!;
      eq([deadView.pool.length, deadView.me?.alive], [0, false], "un eliminato vede ancora calciatori da scegliere");
    }
    if (turnNo > 1) check(await rejection(() => service.enter(stranger.id, superAdmin, tid)), "iscrizione a torneo iniziato accettata");

    // --- scelte valide
    for (const ent of alive) {
      ent.picks = [];
      if (r() < 0.07) {
        stats.forgot += 1;
        continue;
      }
      const attempt = async () => {
        const view = (await service.playerScreen(ent.user, superAdmin, tid)).view!;
        const taken = new Set<string>();
        const slots = fourthOf(ent) ? [1, 2, 3, 4] : [1, 2, 3];
        const choices: { slot: number; playerId: string }[] = [];
        for (const slot of slots) {
          const options = view.pool.filter((item) => item.role === SLOT_ROLE[slot] && !taken.has(item.id));
          const chosen = pick(r, options);
          taken.add(chosen.id);
          choices.push({ slot, playerId: chosen.id });
        }
        await service.savePicks(ent.user, superAdmin, tid, choices);
        ent.picks = choices.map((item) => ({ slot: item.slot, id: item.playerId }));
        stats.picksSaved += choices.length;
      };
      await attempt();
      if (r() < 0.15) await attempt(); // cambia idea: vale l'ultima
      const stored = fake.tables.ps_picks.filter((row) => row.turn_id === currentTurnId(fake, tid) && row.entry_id === entryId(fake, tid, ent.user));
      eq(stored.map((row) => `${row.slot}:${row.player_id}`).sort(), ent.picks.map((item) => `${item.slot}:${item.id}`).sort(), "scelte salvate");
      check(stored.every((row) => row.outcome === "pending"), "una scelta nuova non è 'in attesa'");
    }
    if (alive.length === 0) stats.emptyTournaments += 1;

    // la vista di chi ha scelto
    for (const ent of alive.slice(0, 6)) {
      const view = (await service.playerScreen(ent.user, superAdmin, tid)).view!;
      eq((view.me?.picks ?? []).map((item) => `${item.slot}:${item.playerId}`), ent.picks.slice().sort((a, b) => a.slot - b.slot).map((item) => `${item.slot}:${item.id}`), "scelte mostrate al giocatore");
      check((view.me?.picks ?? []).every((item) => item.outcome === "pending"), "scelte aperte non 'in attesa'");
    }

    // --- l'admin vede chi ha scelto
    const detail = await service.adminDetail(tid);
    const adminRows = (rows: { name: string; picked: number }[]) => rows.map((row) => `${row.name}:${row.picked}`).sort();
    eq(adminRows(detail.entries), adminRows([...ents.values()].map((ent) => ({ name: nameOfUser(ent.user), picked: ent.alive ? ent.picks.length : 0 }))), "scelte per giocatore nel pannello admin");
    const chosenIds = [...new Set(alive.flatMap((ent) => ent.picks.map((item) => item.id)))];
    eq(detail.chosen.map((row) => row.playerId).sort(), chosenIds.slice().sort(), "calciatori scelti nel pannello admin");
    for (const row of detail.chosen) eq(row.times, alive.flatMap((ent) => ent.picks).filter((item) => item.id === row.playerId).length, `quante volte scelto ${row.playerId}`);

    // --- una partita viene rinviata dopo le scelte
    if (r() < 0.2) {
      const candidates = world.matches.filter((match) => match.week === wk && !isHeld(match));
      if (candidates.length) {
        const match = pick(r, candidates);
        const kind = between(r, 0, 2);
        if (kind === 0) match.row.postponed = true;
        else match.row.hold_status = kind === 1 ? "postponed" : "suspended";
        stats.heldAfterPick += 1;
      }
    }

    // --- chiusura
    check(await rejection(() => service.runAdminAction({ action: "settle", id: tid })), "calcolo prima della chiusura accettato");
    check(await rejection(() => service.runAdminAction({ action: "read", id: tid })), "lettura prima della chiusura accettata");
    await service.runAdminAction({ action: "lock", id: tid });
    await service.runAdminAction({ action: "lock", id: tid }); // doppio tocco
    for (const ent of alive.slice(0, 3)) check(await rejection(() => service.savePicks(ent.user, superAdmin, tid, ent.picks.map((item) => ({ slot: item.slot, playerId: item.id })))), "scelta salvata a turno chiuso");
    check(await rejection(() => service.enter(stranger.id, superAdmin, tid)), "iscrizione a turno chiuso accettata");

    const watcher = (await service.playerScreen(users[0].id, superAdmin, tid)).view!;
    check(watcher.turn?.closed === true, "turno non risulta chiuso");
    check(watcher.board !== null, "a turno chiuso le scelte di tutti non si vedono");
    eq(watcher.pool, [], "a turno chiuso restano calciatori da scegliere");
    const board = watcher.board!;
    eq(board.length, entrants, "righe nelle scelte di tutti");
    for (const row of board) {
      const ent = [...ents.values()].find((item) => nameOfUser(item.user) === row.name && item.alive === row.alive && same(row.picks.slice().sort(), ent_names(item, world)))
        ?? [...ents.values()].find((item) => nameOfUser(item.user) === row.name);
      check(ent, `riga delle scelte di tutti senza giocatore: ${row.name}`);
    }
    for (const [a, b] of board.slice(1).map((row, i) => [board[i], row] as const)) check(Number(a.alive) >= Number(b.alive), "le scelte di tutti non hanno prima chi è in gioco");
    for (const ent of ents.values()) {
      const row = board.filter((item) => nameOfUser(ent.user) === item.name).find((item) => same(item.picks.slice().sort(), ent.alive ? ent_names(ent, world) : []) && item.alive === ent.alive);
      check(row, `scelte di tutti: manca o è sbagliata la riga di ${nameOfUser(ent.user)}`);
    }

    // --- risultati: a mano, oppure dalla finta PitchAPI
    type Cell = { goals: number; cards: number; shots: number; found: boolean; manual: boolean };
    const result = new Map<string, Cell>();
    const roleOf = (id: string) => world.players.find((player) => player.id === id)!.role;
    const rollManual = (role: Role) => ({
      goals: r() < (role === "DEF" ? 0.04 : role === "MID" ? 0.1 : 0.2) ? between(r, 1, 3) : 0,
      cards: r() < 0.14 ? between(r, 1, 2) : 0,
      shots: r() < 0.45 ? between(r, 1, 6) : 0,
    });
    const auto = r() < 0.55;
    const needed = chosenIds.filter((id) => playingMatch(world, wk, windowOf(world.players.find((p) => p.id === id)!, wk)!.club));
    const heldChosen = chosenIds.filter((id) => !needed.includes(id));
    if (auto) {
      stats.autoTurns += 1;
      const truth = new Map<string, Truth>();
      for (const id of needed) {
        const player = world.players.find((p) => p.id === id)!;
        const cell = rollManual(roleOf(id));
        truth.set(id, { goals: cell.goals, cards: cell.cards, saved: Math.max(0, cell.shots - cell.goals), blocked: r() < 0.3 ? between(r, 1, 2) : 0, own: roleOf(id) === "DEF" && r() < 0.05 ? 1 : 0, appeared: player.twin || r() < 0.92 });
      }
      const flags = { unfinished: new Set<string>(), brokenScore: new Set<string>() };
      const neededMatches = [...new Set(needed.map((id) => playingMatch(world, wk, windowOf(world.players.find((p) => p.id === id)!, wk)!.club)!))];
      for (const match of neededMatches) {
        const roll = r();
        if (roll < 0.15) flags.unfinished.add(match.id);
        else if (roll < 0.22) flags.brokenScore.add(match.id);
      }
      const source = makeSource(world, wk, truth, flags);
      const waitingIds = () => needed.filter((id) => {
        const match = playingMatch(world, wk, windowOf(world.players.find((p) => p.id === id)!, wk)!.club)!;
        return flags.unfinished.has(match.id) || flags.brokenScore.has(match.id);
      });
      const readNow = async (again: boolean) => {
        const state = await store.loadState(tid);
        return read.readTurn(state, state.turns.find((turn) => !turn.settled_at)!, again, source);
      };
      const manualIds = new Set<string>();
      const firstWaiting = waitingIds();
      const got = await readNow(false);
      eq(got, { read: needed.length - firstWaiting.length, waiting: firstWaiting.length }, "lettura automatica (primo giro)");
      if (firstWaiting.length > 0) {
        stats.pendingBlocks += 1;
        const message = await rejection(() => service.runAdminAction({ action: "settle", id: tid }));
        check(message && /mancano/i.test(message), `calcolo con partite non finite non bloccato: ${message}`);
        flags.unfinished.clear();
        flags.brokenScore.clear();
        eq(await readNow(false), { read: firstWaiting.length, waiting: 0 }, "lettura automatica (secondo giro)");
      }
      eq(await readNow(false), { read: 0, waiting: 0 }, "una lettura ripetuta non rilegge");
      // l'admin corregge a mano qualche calciatore; la rilettura completa non lo tocca
      for (const id of shuffle(r, needed).slice(0, between(r, 0, 3))) {
        const cell = rollManual(roleOf(id));
        await service.runAdminAction({ action: "correct", id: tid, playerId: id, ...cell });
        manualIds.add(id);
        result.set(id, { ...cell, found: true, manual: true });
        stats.manualOverAuto += 1;
      }
      if (r() < 0.5) eq(await readNow(true), { read: needed.length - manualIds.size, waiting: 0 }, "rilettura completa");
      for (const id of needed) {
        if (manualIds.has(id)) continue;
        const player = world.players.find((p) => p.id === id)!;
        const t = truth.get(id)!;
        const found = t.appeared && !player.twin;
        result.set(id, found ? { goals: t.goals, cards: t.cards, shots: t.saved + t.goals, found: true, manual: false } : { goals: 0, cards: 0, shots: 0, found: false, manual: false });
      }
    } else {
      stats.manualTurns += 1;
      if (needed.length > 0) check(await rejection(() => service.runAdminAction({ action: "settle", id: tid })), "calcolo senza dati accettato");
      for (const id of needed) {
        const cell = rollManual(roleOf(id));
        await service.runAdminAction({ action: "correct", id: tid, playerId: id, ...cell });
        result.set(id, { ...cell, found: true, manual: true });
      }
    }
    // calciatori con partita rinviata: persi, salvo una correzione a mano dell'admin
    for (const id of heldChosen) {
      if (r() < 0.2) {
        const cell = rollManual(roleOf(id));
        await service.runAdminAction({ action: "correct", id: tid, playerId: id, ...cell });
        result.set(id, { ...cell, found: true, manual: true });
      }
    }
    check(await rejection(() => service.runAdminAction({ action: "correct", id: tid, playerId: "GK-1", goals: 1, cards: 0, shots: 0 })), "correzione di un calciatore non scelto accettata");
    check(await rejection(() => service.runAdminAction({ action: "correct", id: tid, playerId: chosenIds[0] ?? "x", goals: -1, cards: 0, shots: 0 })), "correzione con numero negativo accettata");
    check(await rejection(() => service.runAdminAction({ action: "correct", id: tid, playerId: chosenIds[0] ?? "x", goals: 99, cards: 0, shots: 0 })), "correzione con 99 gol accettata");

    // --- calcolo del turno (oracolo)
    const hits = (ent: Ent) => ent.picks.map((item) => {
      const cell = result.get(item.id);
      if (!cell) return { ...item, hit: false };
      return { ...item, hit: cell.found && (cell.goals > 0 || cell.cards > 0 || cell.shots >= (roleOf(item.id) === "FWD" ? 2 : 1)) };
    });
    const unknown = [...result.values()].filter((cell) => !cell.found).length;
    if (unknown > 0) {
      const message = await rejection(() => service.runAdminAction({ action: "settle", id: tid }));
      check(message, "calcolo con calciatori non trovati accettato senza conferma");
      stats.forcedSettles += 1;
    }
    const outcome = await service.runAdminAction({ action: "settle", id: tid, force: unknown > 0 });
    const survivors: string[] = [];
    const fallen: string[] = [];
    for (const ent of alive) {
      const mine = hits(ent);
      const passes = mine.some((item) => item.hit);
      const hasFourth = mine.length > 0 && [1, 2, 3].every((slot) => mine.find((item) => item.slot === slot)?.hit);
      if (hasFourth) {
        stats.fourthEarned += 1;
        if (ent.picks.some((item) => item.slot === 4)) stats.fourthChained += 1;
      }
      ent.history.push({ number: turnNo, picks: mine.sort((a, b) => a.slot - b.slot).map((item) => ({ id: item.id, hit: item.hit })) });
      for (const item of mine) ent.burnt.add(item.id);
      ent.prev = Object.fromEntries(mine.map((item) => [item.slot, item.hit]));
      if (passes) survivors.push(ent.user);
      else {
        ent.alive = false;
        ent.out = turnNo;
        fallen.push(ent.user);
      }
    }
    // Chi era già fuori vede comunque i turni dopo la sua eliminazione, vuoti («nessuna scelta»).
    for (const ent of ents.values()) {
      if (alive.includes(ent)) continue;
      ent.history.push({ number: turnNo, picks: [] });
      stats.ghostHistoryRows += 1;
    }
    const lastWeek = wk >= world.weeks;
    let winners: string[] | null = null;
    if (survivors.length === 0) winners = fallen;
    else if (survivors.length === 1 && entrants > 1) winners = survivors;
    else if (lastWeek) winners = survivors;
    const done = winners !== null;

    // --- il database dopo il calcolo
    const state = await store.loadState(tid);
    eq(state.tournament.status, done ? "finished" : "open", "stato del torneo dopo il calcolo");
    if (done) eq([...(state.tournament.winners ?? [])].map((id) => state.entries.find((entry) => entry.id === id)!.user_id).sort(), [...winners!].sort(), "vincitori");
    eq(state.turns.length, done ? turnNo : turnNo + 1, "numero di turni");
    for (const ent of ents.values()) {
      const row = state.entries.find((entry) => entry.user_id === ent.user)!;
      eq([row.status, row.eliminated_turn], [ent.alive ? "alive" : "out", ent.out], `stato di ${ent.user}`);
    }
    for (const ent of alive) {
      const rows = state.picks.filter((row) => row.entry_id === state.entries.find((entry) => entry.user_id === ent.user)!.id && row.turn_id === state.turns[turnNo - 1].id);
      for (const row of rows) eq(row.outcome, ent.history.at(-1)!.picks.find((item) => item.id === row.player_id)!.hit ? "hit" : "miss", `esito di ${row.player_id}`);
    }
    check(state.turns[turnNo - 1].settled_at, "turno non segnato come calcolato");
    if (!done) {
      week += 1;
      eq(state.turns[turnNo].number, turnNo + 1, "numero del nuovo turno");
      eq(state.turns[turnNo].gameweek_id, `w${week}`, "giornata del nuovo turno");
      eq(outcome.note, `Turno calcolato: ${survivors.length} in gioco, ${fallen.length} fuori.`, "nota del calcolo");
    } else eq(outcome.note, "Turno calcolato: torneo finito.", "nota del calcolo finale");

    // --- le schermate dopo il calcolo
    const viewers = [...ents.values()].slice(0, 5);
    for (const ent of viewers) {
      const view = (await service.playerScreen(ent.user, superAdmin, tid)).view!;
      eq([view.alive, view.entrants, view.status], [survivors.length, entrants, done ? "finished" : "open"], `contatori dopo il calcolo (${ent.user})`);
      eq(view.me?.alive, ent.alive, "stato personale dopo il calcolo");
      eq(view.me?.eliminatedTurn, ent.out, "turno di eliminazione");
      eq(view.me?.history.length, ent.history.length, "turni passati");
      ent.history.forEach((item, index) => {
        const shown = view.me!.history[index];
        eq(shown.number, item.number, "numero del turno passato");
        eq(shown.picks.map((pick) => pick.outcome), item.picks.map((pick) => (pick.hit ? "hit" : "miss")), "esiti dei turni passati");
        eq(shown.picks.map((pick) => pick.name), item.picks.map((pick) => world.players.find((p) => p.id === pick.id)!.listed), "nomi dei turni passati");
      });
      if (!done) {
        eq(view.turn?.number, turnNo + 1, "turno mostrato dopo il calcolo");
        eq(view.me?.fourth, ent.alive && fourthOf(ent), "quarta scelta dopo il calcolo");
        eq(view.board, null, "il nuovo turno mostra già le scelte degli altri");
      } else {
        eq((view.winners ?? []).slice().sort(), winners!.map(nameOfUser).sort(), "nomi dei vincitori");
        check(await rejection(() => service.savePicks(ent.user, superAdmin, tid, [])), "scelta salvata a torneo finito");
      }
    }
    // --- controllo di scritte e schermate (HTML vero dei componenti)
    for (const ent of viewers.slice(0, 2)) {
      const screen = await service.playerScreen(ent.user, superAdmin, tid);
      const html = text(renderToStaticMarkup(React.createElement(Game, { initial: screen })));
      checkHtml(html, screen.view!, nameOfUser, done);
    }
    const adminHtml = text(renderToStaticMarkup(React.createElement(Desk, { initial: await service.adminList(), initialDetail: await service.adminDetail(tid), initialTab: "turno", settings: null })));
    check(!/undefined|NaN|\[object|Invalid Date/.test(adminHtml), `schermata admin con testo rotto: ${adminHtml.slice(0, 200)}`);
    stats.htmlChecks += 1;

    if (done) {
      const final = (await service.playerScreen(users[0].id, superAdmin, tid)).view!;
      check(final.pool.length === 0 && !final.canEnter, "torneo finito con scelte ancora aperte");
      check(await rejection(() => service.runAdminAction({ action: "lock", id: tid })), "chiusura su torneo finito accettata");
      if (survivors.length === 0) stats.finishedByTie += 1; else if (survivors.length === 1 && entrants > 1) stats.finishedBySingleWinner += 1; else stats.finishedBySeasonEnd += 1;
      void rules;
      return;
    }
  }
}

function ent_names(ent: Ent, world: World) {
  return ent.picks.slice().sort((a, b) => a.slot - b.slot).map((item) => world.players.find((p) => p.id === item.id)!.listed).sort();
}

function currentTurnId(fake: FakeSupabase, tid: string) {
  return fake.tables.ps_turns.filter((row) => row.tournament_id === tid && !row.settled_at).sort((a, b) => Number(a.number) - Number(b.number))[0]?.id;
}
function entryId(fake: FakeSupabase, tid: string, user: string) {
  return fake.tables.ps_entries.find((row) => row.tournament_id === tid && row.user_id === user)?.id;
}

async function rejection(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message || "(errore senza testo)" : String(error);
  }
}

type View = NonNullable<Awaited<ReturnType<Mods["service"]["playerScreen"]>>["view"]>;
function checkHtml(html: string, view: View, nameOfUser: (id: string) => string, done: boolean) {
  stats.htmlChecks += 1;
  check(!/undefined|NaN|\[object|Invalid Date|\bnull\b/.test(html), `schermata con testo rotto: ${html.slice(0, 300)}`);
  check(html.includes(view.name), "schermata senza il nome del torneo");
  check(html.includes(`${view.alive} in gioco su ${view.entrants}`), `schermata senza il conteggio "${view.alive} in gioco su ${view.entrants}"`);
  if (view.turn) check(html.includes(`turno ${view.turn.number}, giornata ${view.turn.matchday}`), "schermata senza turno e giornata");
  check(html.includes("Regolamento") && html.includes("Se non salvi la scelta in tempo sei fuori."), "regolamento mancante");
  if (done) check(html.includes("Torneo finito."), "torneo finito senza la scritta");
  if (!done && view.turn && view.status === "open") {
    if (view.turn.closed) check(html.includes("Scelte chiuse: si aspettano i risultati."), "scritta di scelte chiuse mancante");
    else if (view.isTest) check(html.includes("Torneo di prova: le scelte le chiude l'admin."), "scritta del torneo di prova mancante");
    else check(/Si sceglie entro (lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica) \d{1,2} \S+ alle ore \d{2}:\d{2}\./.test(html), `scadenza non leggibile: ${html.slice(html.indexOf("Si sceglie"), html.indexOf("Si sceglie") + 80)} / ${html.slice(0, 200)}`);
  }
  if (view.me && !view.me.alive) check(html.includes(view.me.winner ? `vinci a pari merito` : `Sei fuori dal turno ${view.me.eliminatedTurn}.`), "scritta 'Sei fuori' o del pari merito mancante");
  if (view.me?.alive && view.turn && !view.turn.closed && view.status === "open") {
    check(html.includes("La tua scelta") && html.includes("Salva la scelta"), "sezione di scelta mancante");
    check(html.includes("Difensore") && html.includes("Centrocampista") && html.includes("Attaccante"), "ruoli mancanti");
    check(view.me.fourth === html.includes("quarta scelta"), "scritta della quarta scelta sbagliata");
  }
  if (view.board) check(html.includes("Le scelte di tutti"), "scelte di tutti mancanti");
  for (const item of view.me?.history ?? []) check(html.includes(`Turno ${item.number}`), `turno passato ${item.number} mancante`);
  void nameOfUser;
}

// ---------------------------------------------------------------- scenari singoli (con l'orologio)

async function clockScenarios(fake: FakeSupabase, mods: Mods) {
  currentSeed = -1;
  const { service } = mods;
  const r = rng(99);
  const world = buildWorld(r, fake.tables, 4);
  // Torneo vero: la scadenza passa, le scelte si chiudono da sole.
  const created = await service.runAdminAction({ action: "create", name: "Vero", startMatchday: 1, isTest: false });
  const tid = created.id!;
  await service.runAdminAction({ action: "open", id: tid });
  await service.enter("u0", false, tid);
  await service.enter("u1", false, tid);
  const view = (await service.playerScreen("u0", false, tid)).view!;
  check(view.canEnter === false && view.turn?.closed === false, "torneo vero: prima della scadenza");
  check((await service.playerScreen("u2", false, tid)).view!.canEnter === true, "torneo vero: un nuovo utente prima della scadenza non può entrare");
  const choices = [1, 2, 3].map((slot) => ({ slot, playerId: view.pool.filter((item) => item.role === SLOT_ROLE[slot])[0].id }));
  await service.savePicks("u0", false, tid, choices);
  // l'orologio passa la scadenza
  const turn = fake.tables.ps_turns.find((row) => row.tournament_id === tid)!;
  turn.deadline_at = new Date(Date.now() - 60_000).toISOString();
  check(await rejection(() => service.savePicks("u0", false, tid, choices)), "scelta salvata dopo la scadenza");
  check(await rejection(() => service.enter("u3", false, tid)), "iscrizione dopo la scadenza");
  const closed = (await service.playerScreen("u0", false, tid)).view!;
  check(closed.turn?.closed === true && closed.board !== null && closed.canEnter === false, "dopo la scadenza il turno risulta chiuso");
  check(turn.locked_at === null, "scenario: prima del giro automatico il turno non è bloccato");
  await mods.read.advancePlayerSurvivorSafely();
  check(Boolean(turn.locked_at), "il giro automatico non ha chiuso il turno scaduto");
  // un torneo vero non si apre su una giornata già iniziata
  const late = await service.runAdminAction({ action: "create", name: "Tardi", startMatchday: 2, isTest: false });
  for (const row of fake.tables.real_matches.filter((match) => match.gameweek_id === "w2")) row.kickoff_at = new Date(Date.now() - DAY).toISOString();
  const refused = await rejection(() => service.runAdminAction({ action: "open", id: late.id! }));
  check(refused && /già iniziata/.test(refused), `apertura su giornata iniziata: ${refused}`);
  const gone = await rejection(() => service.runAdminAction({ action: "open", id: "non-esiste" }));
  check(gone, "apertura di un torneo inesistente accettata");
  const missing = await rejection(() => service.playerScreen("u0", false, "non-esiste").then((screen) => { if (screen.view && screen.view.id === "non-esiste") throw new Error("mostrato"); }));
  check(!missing, "torneo inesistente: la schermata non si apre");
  const delOpen = await rejection(() => service.runAdminAction({ action: "delete", id: tid }));
  check(delOpen, "cancellazione di un torneo vero già aperto accettata");
  void world;
}

// ---------------------------------------------------------------- avvio

type Mods = {
  service: typeof import("../lib/server/player-survivor/service");
  read: typeof import("../lib/server/player-survivor/read");
  store: typeof import("../lib/server/player-survivor/store");
  rules: typeof import("../lib/player-survivor/rules");
  Game: typeof import("../components/player-survivor/Game").PlayerSurvivorGame;
  Desk: typeof import("../components/player-survivor/Desk").PlayerSurvivorDesk;
};

function arg(name: string, fallback: number) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? Number(process.argv[at + 1]) : fallback;
}

export async function main() {
  const from = arg("from", 0);
  const count = arg("count", 20);
  const tables: Tables = Object.fromEntries(["seasons", "clubs", "season_clubs", "club_translations", "gameweeks", "real_matches", "players", "player_registrations", "profiles", "ps_tournaments", "ps_turns", "ps_entries", "ps_picks", "ps_results"].map((name) => [name, [] as Row[]]));
  const fake = new FakeSupabase(tables);
  process.env.NEXT_PUBLIC_SUPABASE_URL = await fake.start();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "finta";
  const mods: Mods = {
    service: await import("../lib/server/player-survivor/service"),
    read: { ...(await import("../lib/server/player-survivor/read")) },
    store: await import("../lib/server/player-survivor/store"),
    rules: await import("../lib/player-survivor/rules"),
    Game: (await import("../components/player-survivor/Game")).PlayerSurvivorGame,
    Desk: (await import("../components/player-survivor/Desk")).PlayerSurvivorDesk,
  };
  const started = Date.now();
  let aborted = 0;
  try {
    try {
      await clockScenarios(fake, mods);
    } catch (error) {
      if (!(error instanceof SimAbort)) failures.push({ seed: -1, turn: 0, what: `errore imprevisto negli scenari con l'orologio: ${(error as Error).stack?.split("\n").slice(0, 4).join(" | ")}` });
      aborted += 1;
    }
    for (let seed = from; seed < from + count; seed += 1) {
      try {
        await simulate(seed, fake, mods);
      } catch (error) {
        aborted += 1;
        if (process.env.DEBUG_SIM) console.log(JSON.stringify({ t: tables.ps_tournaments, turns: tables.ps_turns, e: tables.ps_entries, weeks: tables.gameweeks.length }));
        if (!(error instanceof SimAbort)) failures.push({ seed, turn: currentTurn, what: `errore imprevisto: ${(error as Error).stack?.split("\n").slice(0, 4).join(" | ")}` });
      }
    }
  } finally {
    await fake.stop();
  }
  const summary = { from, count, seconds: Math.round((Date.now() - started) / 1000), checks, aborted, failures: failures.slice(0, 40), stats };
  console.log(`RESULT ${JSON.stringify(summary)}`);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().then((summary) => process.exit(summary.failures.length ? 1 : 0));
}
