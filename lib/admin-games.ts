// I numeri e le cose da fare di ogni gioco nell'area admin. Solo calcoli: niente database né rete.
import { signupSeries, type DashboardProblem, type SignupSeries } from "@/lib/admin-dashboard";
import { ADMIN_GAME_PAGES, ADMIN_LINKS } from "@/lib/admin-area";
import type { GameId } from "@/lib/games";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export type GameTile = { label: string; value: number };

export type GameSummary = {
  game: GameId;
  /** La riga sotto il nome del gioco: a che punto è. */
  status: string;
  tiles: GameTile[];
  todos: DashboardProblem[];
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Quanto manca, detto a parole, per le scadenze entro un giorno. */
function closingIn(left: number) {
  const hours = Math.floor(left / HOUR);
  return hours < 1 ? "Si chiude tra meno di un'ora." : `Si chiude tra ${plural(hours, "ora", "ore")}.`;
}

export type SurvivorPath = {
  alive: boolean;
  excluded: boolean;
  unclaimed: boolean;
  missed: boolean;
  paid: boolean;
  referral: boolean;
  rebuys: { paid: boolean }[];
  options: string[];
  pickClubId: string | null;
};

/** Il pezzo del torneo che serve ai conti: lo stesso che vede il pannello. */
export type SurvivorNumbersView = {
  tournament: { status: string };
  started: boolean;
  turn: { number: number; closed: boolean; deadlineAt: number | null } | null;
  verdict: string;
  players: { paths: SurvivorPath[] }[];
};

/** Quante cifre restano da incassare su un percorso: la quota e ogni rientro. */
export function pathDue(path: SurvivorPath) {
  if (path.excluded || path.missed) return 0;
  return (!path.referral && !path.paid ? 1 : 0) + path.rebuys.filter((rebuy) => !rebuy.paid).length;
}

/** Quante quote ha già pagato su un percorso: l'iscrizione e ogni rientro segnati «Pagato». */
export function pathPaid(path: Pick<SurvivorPath, "paid" | "referral" | "rebuys">) {
  return (!path.referral && path.paid ? 1 : 0) + path.rebuys.filter((rebuy) => rebuy.paid).length;
}

/** «30 €»; senza quota impostata si contano le quote: «3 quote». */
export function spentText(count: number, fee: number | null) {
  if (fee === null) return `${count} ${count === 1 ? "quota" : "quote"}`;
  return `${(Math.round(count * fee * 100) / 100).toLocaleString("it-IT")} €`;
}

export function survivorSummary(game: "survivor" | "lms", views: SurvivorNumbersView[], now: number): GameSummary {
  const href = ADMIN_GAME_PAGES[game];
  const todos: DashboardProblem[] = [];
  const paths = views.flatMap((view) => view.players.flatMap((player) => player.paths));
  const enrolled = views.reduce((sum, view) => sum + view.players.length, 0);
  const alive = paths.filter((path) => path.alive && !path.excluded && !path.unclaimed).length;
  const due = paths.reduce((sum, path) => sum + pathDue(path), 0);
  let missing = 0;
  for (const view of views) {
    const turn = view.turn;
    if (!turn || turn.closed) continue;
    const without = view.players.flatMap((player) => player.paths).filter((path) => path.options.length > 0 && !path.pickClubId).length;
    missing += without;
    const left = turn.deadlineAt === null ? null : turn.deadlineAt - now;
    if (without > 0 && left !== null && left > 0 && left <= DAY) {
      todos.push({ id: `${game}-picks`, tone: "warn", title: plural(without, "giocatore senza scelta", "giocatori senza scelta"), detail: closingIn(left), href });
    }
  }
  if (due > 0) todos.push({ id: `${game}-due`, tone: "warn", title: plural(due, "quota da incassare", "quote da incassare"), detail: "Segna chi ha pagato.", href });
  if (views.some((view) => view.verdict === "out_of_turns")) {
    todos.push({ id: `${game}-end`, tone: "bad", title: "Campionato finito", detail: "Premia chi è ancora in gioco.", href: `${href}?scheda=turno` });
  }

  const first = views[0];
  const status = !first
    ? "Nessun torneo aperto"
    : !first.started ? "Iscrizioni aperte"
      : first.turn ? `Turno ${first.turn.number}` : "In corso";
  return {
    game,
    status,
    tiles: [{ label: "Iscritti", value: enrolled }, { label: "In gioco", value: alive }, { label: "Da incassare", value: due }, { label: "Senza scelta", value: missing }],
    todos,
  };
}

export type PlayerSurvivorNumbers = {
  turn: { number: number; closed: boolean; deadline: number } | null;
  entries: { alive: boolean; picked: number }[];
};

export function playerSurvivorSummary(tournaments: PlayerSurvivorNumbers[], now: number): GameSummary {
  const href = ADMIN_GAME_PAGES["player-survivor"];
  const todos: DashboardProblem[] = [];
  const entries = tournaments.flatMap((item) => item.entries);
  const alive = entries.filter((entry) => entry.alive).length;
  let missing = 0;
  for (const { turn, entries: own } of tournaments) {
    if (!turn) continue;
    if (turn.closed) {
      todos.push({ id: "ps-settle", tone: "warn", title: `Turno ${turn.number} da calcolare`, detail: "Leggi i tiri, controlla e calcola.", href: `${href}?scheda=turno` });
      continue;
    }
    const without = own.filter((entry) => entry.alive && entry.picked === 0).length;
    missing += without;
    const left = turn.deadline - now;
    if (without > 0 && left > 0 && left <= DAY) {
      todos.push({ id: "ps-picks", tone: "warn", title: plural(without, "giocatore senza scelta", "giocatori senza scelta"), detail: closingIn(left), href });
    }
  }
  const turn = tournaments[0]?.turn;
  return {
    game: "player-survivor",
    status: tournaments.length === 0 ? "Nessun torneo aperto" : turn ? `Turno ${turn.number}` : "In corso",
    tiles: [{ label: "Iscritti", value: entries.length }, { label: "In gioco", value: alive }, { label: "Senza scelta", value: missing }],
    todos,
  };
}

/**
 * Il gioco bonus va ripubblicato a mano: lo si ricorda solo nei giochi dove è già partito,
 * quando quello a schermo è chiuso e c'è una partita da proporre.
 */
export function pronosticoTodo(
  game: "survivor" | "lms",
  items: { closesAt: number }[],
  upcoming: number,
  now: number,
): DashboardProblem | null {
  if (items.length === 0 || upcoming === 0 || items.some((item) => item.closesAt > now)) return null;
  return {
    id: `${game}-pronostico`,
    tone: "warn",
    title: "Gioco bonus da scegliere",
    detail: "Quello di prima è già iniziato.",
    href: `${ADMIN_LINKS.pronostico.href}?gioco=${game}`,
  };
}

export function ambassadorTodo(pending: number): DashboardProblem | null {
  if (pending === 0) return null;
  return { id: "ambassador", tone: "warn", title: plural(pending, "Ambassador da approvare", "Ambassador da approvare"), detail: "Richieste in attesa.", href: ADMIN_LINKS.ambassador.href };
}

export type Joined = { user: string; at: string };

export type GamePeople = {
  game: GameId;
  joined: number;
  active: number;
  newThisWeek: number;
  signups: SignupSeries;
};

/** Persone vere di un gioco: ognuna conta una volta, dal primo giorno in cui è entrata. */
export function gamePeople(game: GameId, joined: Joined[], active: Iterable<string>, real: ReadonlySet<string>, now: number, openedAt: number | null = null): GamePeople {
  const first = new Map<string, number>();
  for (const item of joined) {
    if (!real.has(item.user)) continue;
    const at = new Date(item.at).getTime();
    first.set(item.user, Math.min(first.get(item.user) ?? Infinity, at));
  }
  return {
    game,
    joined: first.size,
    active: new Set([...active].filter((id) => first.has(id))).size,
    newThisWeek: [...first.values()].filter((at) => now - at < 7 * DAY).length,
    signups: signupSeries([...first.values()], openedAt, now),
  };
}
