// Il tabellone del turno: chi va avanti, chi è caduto, quali squadre sono state scelte.
// Le scelte degli altri entrano qui solo a turno chiuso.
import { currentTurn, turnClosed, usedClubs, withAutoPicks, type Path, type Pick, type Snapshot, type Turn, type TurnMatch } from "./engine";
import { clubChoices, pickOutcome, type PickOutcome } from "./rules";
import { pathLabel } from "./labels";

export type RowState = "passed" | "out" | "waiting";
/** A partita in corso: come sta andando la squadra scelta. */
export type Standing = "ahead" | "level" | "behind";

export type BoardEntry = {
  /** Il percorso. */
  id: string;
  playerId: string;
  name: string;
  mine: boolean;
  label: string;
  clubId: string | null;
  state: RowState;
  standing: Standing | null;
};

export type BoardTeam = {
  id: string;
  name: string;
  short: string;
  /** Persone diverse che l'hanno scelta. */
  people: number;
  paths: number;
  outcome: PickOutcome;
  /** «Inter 2-0 Milan» appena la partita è finita. */
  match: string | null;
  playing: { score: string; standing: Standing; halfTime: boolean } | null;
};

export type RoundBoard = {
  turn: number;
  matchday: number | null;
  /** Chiuso ma non ancora giudicato: i colori possono ancora cambiare. */
  live: boolean;
  passed: number;
  out: number;
  waiting: number;
  /** Tra quelli in attesa, chi ha la squadra in campo: vincendo o no. */
  playingAhead: number;
  playingBehind: number;
  noPick: number;
  teams: BoardTeam[];
  entries: BoardEntry[];
  matches: MatchView[];
};

/** Quante volte una squadra è stata scelta nei turni chiusi, e quante è costata l'eliminazione. */
export type BoardFavourite = { id: string; name: string; short: string; picks: number; out: number; pending: number };

export type TeamRecord = BoardFavourite & { /** Volte in cui è passata. */ alive: number; /** Percentuale di passaggi sulle scelte già decise. */ rate: number };

/**
 * Le squadre più e meno affidabili: quante volte chi le ha scelte è passato, sulle scelte già decise.
 * Una squadra non sta mai in tutti e due gli elenchi.
 */
export function reliability(teams: readonly BoardFavourite[], size = 5): { best: TeamRecord[]; worst: TeamRecord[] } {
  const rows = teams.flatMap((team) => {
    const alive = team.picks - team.out - team.pending;
    const decided = alive + team.out;
    return decided > 0 ? [{ ...team, alive, rate: Math.round((alive / decided) * 100) }] : [];
  });
  const byName = (left: TeamRecord, right: TeamRecord) => left.name.localeCompare(right.name, "it");
  const best = [...rows].sort((a, b) => b.rate - a.rate || b.alive - a.alive || byName(a, b)).slice(0, Math.min(size, Math.ceil(rows.length / 2)));
  const taken = new Set(best.map((team) => team.id));
  const worst = rows.filter((team) => !taken.has(team.id)).sort((a, b) => a.rate - b.rate || b.out - a.out || byName(a, b)).slice(0, size);
  return { best, worst };
}

/** Un turno visto dall'alto: quanti sono passati o caduti, chi era il gregge, chi ha fatto strage. */
export type TurnDigest = {
  turn: number;
  matchday: number | null;
  live: boolean;
  passed: number;
  waiting: number;
  out: number;
  /** Di cui senza scelta. */
  noPick: number;
  /** La squadra scelta da più percorsi. */
  crowd: DigestTeam | null;
  /** La squadra che ha fatto cadere più percorsi. */
  killer: DigestTeam | null;
  /** Le altre squadre con gli stessi eliminati della prima, per non nasconderle. */
  killerTies: string[];
  /** La squadra scelta da meno gente, con chi l'ha scelta. Solo con almeno 8 scelte e al massimo 3 percorsi. */
  rarest: (DigestTeam & { who: string[] }) | null;
};
export type DigestTeam = { id: string; name: string; short: string; paths: number; outcome: PickOutcome };

/** Le statistiche in più, tutte ricavate dai turni chiusi: nessuna scelta ancora segreta. */
export type BoardInsights = {
  /** Dal primo turno al più recente. */
  turns: TurnDigest[];
  /** Percorsi tornati in vita con un rebuy. */
  rebought: number;
  /** I percorsi di chi guarda: quante squadre gli restano libere. */
  mine: { label: string; alive: boolean; free: number; /** Le squadre che può ancora scegliere. */ freeIds: string[] }[];
  /** Squadre libere in media tra i percorsi ancora in gioco. */
  avgFree: number | null;
  clubCount: number;
};

/** Un percorso nell'elenco «in gioco / eliminati» della Home. */
export type RosterPerson = { id: string; playerId: string; name: string; /** Vuoto per il primo percorso. */ label: string; mine: boolean };
/** Un percorso caduto: con quale squadra, in quale partita e in quale turno (anche passato). */
export type RosterOut = RosterPerson & {
  turn: number | null;
  matchday: number | null;
  /** Il nome della squadra scelta; vuoto se non aveva scelto. */
  club: string;
  /** «Inter 1-1 Milan»; null se la partita non si conosce. */
  match: string | null;
};

export type Board = {
  /** Account che partecipano (persone, non percorsi). */
  players: number;
  /** Percorsi ancora in gioco e percorsi caduti, adesso. */
  alive: number;
  out: number;
  /** I turni con le scelte visibili, dal più recente. */
  rounds: { turn: number; live: boolean }[];
  round: RoundBoard | null;
  favourites: BoardFavourite[];
  /** Tra i percorsi ancora in gioco, quanti hanno già usato ogni squadra (solo turni chiusi). */
  usage: { paths: number; teams: { id: string; name: string; short: string; used: number }[] };
  /** Chi partecipa, con quanti percorsi ha ancora vivi (0 = eliminato). */
  entrants: { name: string; mine: boolean; paths: number }[];
  /** Chi è ancora in gioco e chi è caduto, con la partita che l'ha eliminato. */
  roster: { alive: RosterPerson[]; out: RosterOut[] };
  insights: BoardInsights;
};

/** La partita come la mostra il calendario Serie A. */
export type MatchView = {
  id: string;
  kickoffAt: number | null;
  homeId: string;
  awayId: string;
  home: string;
  away: string;
  homeName: string;
  awayName: string;
  homeGoals: number | null;
  awayGoals: number | null;
  held: boolean;
  /** In corso: i gol sono parziali. */
  live: boolean;
};

export function matchViews(snapshot: Snapshot, matches: TurnMatch[]): MatchView[] {
  const clubs = new Map(snapshot.clubs.map((club) => [club.id, club]));
  return matches.map(shownMatch).map((match) => ({
    id: match.id,
    kickoffAt: match.kickoffAt,
    homeId: match.homeClubId,
    awayId: match.awayClubId,
    home: clubs.get(match.homeClubId)?.short ?? "?",
    away: clubs.get(match.awayClubId)?.short ?? "?",
    homeName: clubs.get(match.homeClubId)?.name ?? "Squadra",
    awayName: clubs.get(match.awayClubId)?.name ?? "Squadra",
    homeGoals: inPlay(match)?.goals[0] ?? match.homeGoals,
    awayGoals: inPlay(match)?.goals[1] ?? match.awayGoals,
    held: match.held,
    live: inPlay(match) !== null,
  }));
}

function inPlay(match: TurnMatch) {
  return match.finished || match.held ? null : match.playing ?? null;
}

function standingOf(clubId: string, match: TurnMatch): Standing | null {
  const playing = inPlay(match);
  if (!playing) return null;
  const [home, away] = playing.goals;
  if (home === away) return "level";
  return (home > away) === (match.homeClubId === clubId) ? "ahead" : "behind";
}

const matchWith = (matches: TurnMatch[], clubId: string) => matches.find((item) => item.homeClubId === clubId || item.awayClubId === clubId);

/** Il risultato da mostrare: quello ufficiale, o quello a partita finita in attesa del verdetto. */
export function shownMatch(match: TurnMatch): TurnMatch {
  if (match.finished || match.held || !match.live) return match;
  return { ...match, homeGoals: match.live[0], awayGoals: match.live[1], finished: true };
}

const STATE: Record<PickOutcome, RowState> = { won: "passed", postponed: "passed", lost: "out", pending: "waiting" };

function indexed(snapshot: Snapshot) {
  const picks = new Map<string, Pick>(snapshot.picks.map((pick) => [`${pick.pathId}:${pick.turnId}`, pick]));
  const rebought = new Set(snapshot.rebuys.map((rebuy) => `${rebuy.pathId}:${rebuy.eliminatedTurn}`));
  const players = new Map(snapshot.players.map((player) => [player.id, player]));
  return { picks, rebought, players };
}

/** Com'è andato un percorso in un turno chiuso; null se in quel turno non c'era. */
function entryFor(index: ReturnType<typeof indexed>, path: Path, turn: Turn, matches: TurnMatch[]) {
  const pick = index.picks.get(`${path.id}:${turn.id}`);
  const fellHere = path.eliminatedTurn === turn.number || index.rebought.has(`${path.id}:${turn.number}`);
  if (turn.settledAt !== null) {
    if (!pick && !fellHere) return null;
    return { clubId: pick?.clubId ?? null, state: fellHere ? "out" as const : "passed" as const, outcome: pick?.outcome ?? null };
  }
  if (!pick && path.status !== "alive") return null;
  const outcome = pick ? pickOutcome(pick.clubId, matches) : null;
  return { clubId: pick?.clubId ?? null, state: outcome ? STATE[outcome] : "out" as const, outcome };
}

function roundBoard(snapshot: Snapshot, index: ReturnType<typeof indexed>, turn: Turn, userId: string | null): RoundBoard {
  const clubs = new Map(snapshot.clubs.map((club) => [club.id, club]));
  const matches = turn.matches.map(shownMatch);
  const entries: BoardEntry[] = [];
  const teams = new Map<string, { people: Set<string>; paths: number; outcome: PickOutcome }>();

  for (const path of snapshot.paths) {
    if (path.excluded) continue;
    const found = entryFor(index, path, turn, matches);
    const player = index.players.get(path.playerId);
    if (!found || !player) continue;
    const own = found.clubId && found.state === "waiting" ? matchWith(matches, found.clubId) : undefined;
    entries.push({
      id: path.id,
      playerId: player.id,
      name: player.name,
      mine: userId !== null && player.userId === userId,
      label: pathLabel(path, snapshot.paths),
      clubId: found.clubId,
      state: found.state,
      standing: own ? standingOf(found.clubId!, own) : null,
    });
    if (!found.clubId) continue;
    const team = teams.get(found.clubId) ?? { people: new Set<string>(), paths: 0, outcome: found.outcome ?? "pending" };
    team.people.add(player.id);
    team.paths += 1;
    teams.set(found.clubId, team);
  }

  const count = (state: RowState) => entries.filter((entry) => entry.state === state).length;
  return {
    turn: turn.number,
    matchday: turn.matchday,
    live: turn.settledAt === null,
    passed: count("passed"),
    out: count("out"),
    waiting: count("waiting"),
    playingAhead: entries.filter((entry) => entry.standing === "ahead").length,
    playingBehind: entries.filter((entry) => entry.standing === "level" || entry.standing === "behind").length,
    noPick: entries.filter((entry) => entry.clubId === null).length,
    matches: matchViews(snapshot, turn.matches),
    teams: [...teams].map(([id, team]) => {
      const match = matchWith(matches, id);
      const standing = match ? standingOf(id, match) : null;
      const short = (clubId: string) => clubs.get(clubId)?.short ?? "?";
      return {
        id,
        name: clubs.get(id)?.name ?? "Squadra",
        short: short(id),
        people: team.people.size,
        paths: team.paths,
        outcome: team.outcome,
        match: match && match.finished && !match.held && match.homeGoals !== null && match.awayGoals !== null
          ? `${short(match.homeClubId)} ${match.homeGoals}-${match.awayGoals} ${short(match.awayClubId)}`
          : null,
        playing: match && standing
          ? {
            score: `${short(match.homeClubId)} ${match.playing!.goals[0]}-${match.playing!.goals[1]} ${short(match.awayClubId)}`,
            standing,
            halfTime: match.playing!.halfTime,
          }
          : null,
      };
    }).sort((left, right) => right.people - left.people || right.paths - left.paths || left.name.localeCompare(right.name, "it")),
    entries: entries.sort((left, right) => Number(right.mine) - Number(left.mine) || left.name.localeCompare(right.name, "it") || left.label.localeCompare(right.label, "it")),
  };
}

function favourites(snapshot: Snapshot, shown: Turn[]): BoardFavourite[] {
  const counted = new Set(snapshot.paths.filter((path) => !path.excluded).map((path) => path.id));
  const turns = new Map(shown.map((turn) => [turn.id, turn.settledAt === null ? turn.matches.map(shownMatch) : null]));
  const totals = new Map<string, { picks: number; out: number; pending: number }>();
  for (const pick of snapshot.picks) {
    const matches = turns.get(pick.turnId);
    if (matches === undefined || !counted.has(pick.pathId)) continue;
    const outcome = matches ? pickOutcome(pick.clubId, matches) : pick.outcome;
    const total = totals.get(pick.clubId) ?? { picks: 0, out: 0, pending: 0 };
    total.picks += 1;
    if (outcome === "lost") total.out += 1;
    if (outcome === "pending") total.pending += 1;
    totals.set(pick.clubId, total);
  }
  const clubs = new Map(snapshot.clubs.map((club) => [club.id, club]));
  return [...totals].map(([id, total]) => ({ id, name: clubs.get(id)?.name ?? "Squadra", short: clubs.get(id)?.short ?? "?", ...total }))
    .sort((left, right) => right.picks - left.picks || left.name.localeCompare(right.name, "it"));
}

function digest(snapshot: Snapshot, index: ReturnType<typeof indexed>, turn: Turn): TurnDigest {
  const clubs = new Map(snapshot.clubs.map((club) => [club.id, club]));
  const matches = turn.matches.map(shownMatch);
  const teams = new Map<string, { paths: number; out: number; outcome: PickOutcome; who: string[] }>();
  let passed = 0;
  let waiting = 0;
  let out = 0;
  let noPick = 0;
  for (const path of snapshot.paths) {
    if (path.excluded) continue;
    const found = entryFor(index, path, turn, matches);
    if (!found) continue;
    if (found.state === "passed") passed += 1;
    else if (found.state === "waiting") waiting += 1;
    else out += 1;
    if (!found.clubId) {
      noPick += 1;
      continue;
    }
    const team = teams.get(found.clubId) ?? { paths: 0, out: 0, outcome: found.outcome ?? "pending", who: [] };
    team.paths += 1;
    if (found.state === "out") team.out += 1;
    if (team.who.length < 3) team.who.push(index.players.get(path.playerId)?.name ?? "");
    teams.set(found.clubId, team);
  }
  const named = (id: string, team: { paths: number; outcome: PickOutcome }): DigestTeam => ({
    id,
    name: clubs.get(id)?.name ?? "Squadra",
    short: clubs.get(id)?.short ?? "?",
    paths: team.paths,
    outcome: team.outcome,
  });
  const byName = (left: string, right: string) => (clubs.get(left)?.name ?? "").localeCompare(clubs.get(right)?.name ?? "", "it");
  const rows = [...teams];
  const crowd = [...rows].sort((a, b) => b[1].paths - a[1].paths || byName(a[0], b[0]))[0];
  const killer = [...rows].filter(([, team]) => team.out > 0).sort((a, b) => b[1].out - a[1].out || byName(a[0], b[0]))[0];
  const rarest = rows.length >= 2 ? [...rows].sort((a, b) => a[1].paths - b[1].paths || byName(a[0], b[0]))[0] : undefined;
  const picks = rows.reduce((sum, [, team]) => sum + team.paths, 0);
  return {
    turn: turn.number,
    matchday: turn.matchday,
    live: turn.settledAt === null,
    passed,
    waiting,
    out,
    noPick,
    crowd: crowd ? named(crowd[0], crowd[1]) : null,
    killer: killer ? { ...named(killer[0], killer[1]), paths: killer[1].out } : null,
    killerTies: killer ? rows.filter(([id, team]) => id !== killer[0] && team.out === killer[1].out).sort((a, b) => byName(a[0], b[0])).map(([id]) => clubs.get(id)?.name ?? "Squadra") : [],
    rarest: rarest && picks >= 8 && rarest[1].paths <= 3 ? { ...named(rarest[0], rarest[1]), who: rarest[1].who } : null,
  };
}

function insights(snapshot: Snapshot, index: ReturnType<typeof indexed>, shown: Turn[], standing: Path[], userId: string | null): BoardInsights {
  // Come in `usage`: i turni ancora aperti non si guardano, lì le scelte sono segrete.
  const visible = new Set(shown.map((turn) => turn.id));
  const seen = { ...snapshot, picks: snapshot.picks.filter((pick) => visible.has(pick.turnId)) };
  const ids = snapshot.clubs.map((club) => club.id);
  const freeIds = (path: Path) => clubChoices(ids, usedClubs(seen, path.id)).available;
  const free = (path: Path) => freeIds(path).length;
  const alive = new Set(standing.map((path) => path.id));
  const mine = userId === null ? [] : snapshot.paths
    .filter((path) => !path.excluded && index.players.get(path.playerId)?.userId === userId)
    .map((path) => ({ label: pathLabel(path, snapshot.paths), alive: alive.has(path.id), free: free(path), freeIds: freeIds(path) }));
  const total = standing.reduce((sum, path) => sum + free(path), 0);
  return {
    turns: [...shown].reverse().map((turn) => digest(snapshot, index, turn)),
    rebought: snapshot.rebuys.length,
    mine,
    avgFree: standing.length > 0 ? total / standing.length : null,
    clubCount: ids.length,
  };
}

function usage(snapshot: Snapshot, alive: Path[], shown: Turn[]) {
  // I turni ancora aperti non si guardano: lì le scelte sono segrete.
  const visible = new Set(shown.map((turn) => turn.id));
  const seen = { ...snapshot, picks: snapshot.picks.filter((pick) => visible.has(pick.turnId)) };
  const ids = snapshot.clubs.map((club) => club.id);
  const totals = new Map(ids.map((id) => [id, 0]));
  for (const path of alive) {
    const free = new Set(clubChoices(ids, usedClubs(seen, path.id)).available);
    for (const id of ids) if (!free.has(id)) totals.set(id, totals.get(id)! + 1);
  }
  return {
    paths: alive.length,
    teams: snapshot.clubs.map((club) => ({ id: club.id, name: club.name, short: club.short, used: totals.get(club.id)! }))
      .sort((left, right) => right.used - left.used || left.name.localeCompare(right.name, "it")),
  };
}

/** Chi è in gioco e chi è fuori (con la partita che l'ha fatto cadere), per l'elenco che si apre dalla Home. */
function rosterOf(snapshot: Snapshot, index: ReturnType<typeof indexed>, counted: Path[], standing: Path[], fallen: Set<string>, live: Turn | null, userId: string | null) {
  const clubs = new Map(snapshot.clubs.map((club) => [club.id, club]));
  const still = new Set(standing.map((path) => path.id));
  const person = (path: Path): RosterPerson => {
    const player = index.players.get(path.playerId);
    const label = pathLabel(path, snapshot.paths);
    return { id: path.id, playerId: path.playerId, name: player?.name ?? "?", label: label === "Percorso 1" ? "" : label.replace("Percorso ", "P"), mine: userId !== null && player?.userId === userId };
  };
  const byName = (left: RosterPerson, right: RosterPerson) => Number(right.mine) - Number(left.mine) || left.name.localeCompare(right.name, "it") || left.label.localeCompare(right.label, "it");
  const alive = counted.filter((path) => still.has(path.id)).map(person).sort(byName);
  const out = counted.filter((path) => !still.has(path.id)).map((path): RosterOut & { order: number } => {
    const turn = live && fallen.has(path.id) ? live : snapshot.turns.find((item) => item.number === path.eliminatedTurn) ?? null;
    const pick = turn ? index.picks.get(`${path.id}:${turn.id}`) : undefined;
    const club = pick ? clubs.get(pick.clubId) : undefined;
    const match = turn && pick ? matchWith(turn.matches.map(shownMatch), pick.clubId) : undefined;
    const score = match && match.homeGoals !== null && match.awayGoals !== null ? `${match.homeGoals}-${match.awayGoals}` : "–";
    const short = (clubId: string) => clubs.get(clubId)?.short ?? "?";
    return {
      ...person(path),
      turn: turn?.number ?? null,
      matchday: turn?.matchday ?? null,
      club: club?.name ?? "",
      match: match ? `${short(match.homeClubId)} ${score} ${short(match.awayClubId)}` : null,
      order: turn?.number ?? 0,
    };
  }).sort((left, right) => right.order - left.order || byName(left, right)).map(({ order: _order, ...rest }) => rest);
  return { alive, out };
}

export function boardView(raw: Snapshot, userId: string | null, now: number, wantedTurn: number | null = null): Board {
  const snapshot = withAutoPicks(raw, now);
  const index = indexed(snapshot);
  const current = currentTurn(snapshot);
  // Oltre il turno da giudicare non si guarda: lì non si sa ancora chi c'è.
  const shown = snapshot.turns
    .filter((turn) => (current === null || turn.number <= current.number) && (turn.settledAt !== null || turnClosed(turn, now)))
    .sort((left, right) => right.number - left.number);
  const turn = shown.find((item) => item.number === wantedTurn) ?? shown[0] ?? null;
  const round = turn ? roundBoard(snapshot, index, turn, userId) : null;

  const counted = snapshot.paths.filter((path) => !path.excluded);
  const live = shown[0] && shown[0].settledAt === null ? shown[0] : null;
  const latest = live ? (live === turn ? round! : roundBoard(snapshot, index, live, userId)) : null;
  // Nel turno in corso chi ha già perso (o non ha scelto) è tra i caduti, anche se il verdetto arriva dopo.
  const fallen = new Set(latest?.entries.filter((entry) => entry.state === "out").map((entry) => entry.id));
  const standing = counted.filter((path) => path.status === "alive" && !fallen.has(path.id));
  const alive = standing.length;

  const entrants = snapshot.players.flatMap((player) => {
    if (!counted.some((path) => path.playerId === player.id)) return [];
    const paths = standing.filter((path) => path.playerId === player.id).length;
    return [{ name: player.name, mine: userId !== null && player.userId === userId, paths }];
  }).sort((left, right) => Number(right.mine) - Number(left.mine) || right.paths - left.paths || left.name.localeCompare(right.name, "it"));

  return {
    players: entrants.length,
    alive,
    out: counted.length - alive,
    rounds: shown.map((item) => ({ turn: item.number, live: item.settledAt === null })),
    round,
    favourites: favourites(snapshot, shown),
    usage: usage(snapshot, standing, shown),
    entrants,
    roster: rosterOf(snapshot, index, counted, standing, fallen, live, userId),
    insights: insights(snapshot, index, shown, standing, userId),
  };
}

/** Una tappa del percorso di una persona: la squadra scelta in un turno e com'è andata. */
export type PathStep = { turn: number; matchday: number | null; clubId: string | null; name: string; short: string; state: RowState; standing: Standing | null };
export type PathHistory = { id: string; name: string; label: string; state: "alive" | "out"; steps: PathStep[] };

/** Il cammino di un percorso, turno per turno. Solo i turni chiusi: le scelte aperte restano segrete. */
export function pathHistory(snapshot: Snapshot, pathId: string, now: number): PathHistory | null {
  const path = snapshot.paths.find((item) => item.id === pathId);
  const player = path ? snapshot.players.find((item) => item.id === path.playerId) : undefined;
  if (!path || !player || path.excluded) return null;
  const index = indexed(snapshot);
  const current = currentTurn(snapshot);
  const clubs = new Map(snapshot.clubs.map((club) => [club.id, club]));
  const steps: PathStep[] = [];
  for (const turn of [...snapshot.turns].sort((left, right) => left.number - right.number)) {
    if (current !== null && turn.number > current.number) continue;
    if (turn.settledAt === null && !turnClosed(turn, now)) continue;
    const matches = turn.matches.map(shownMatch);
    const found = entryFor(index, path, turn, matches);
    if (!found) continue;
    const own = found.clubId && found.state === "waiting" ? matchWith(matches, found.clubId) : undefined;
    steps.push({
      turn: turn.number,
      matchday: turn.matchday,
      clubId: found.clubId,
      name: found.clubId ? clubs.get(found.clubId)?.name ?? "Squadra" : "",
      short: found.clubId ? clubs.get(found.clubId)?.short ?? "?" : "",
      state: found.state,
      standing: own ? standingOf(found.clubId!, own) : null,
    });
  }
  const fallen = steps.some((step) => step.state === "out");
  return { id: path.id, name: player.name, label: pathLabel(path, snapshot.paths), state: path.status === "alive" && !fallen ? "alive" : "out", steps };
}
