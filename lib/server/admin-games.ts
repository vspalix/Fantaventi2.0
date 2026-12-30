import { playerSurvivorSummary, pronosticoTodo, survivorSummary, type GameSummary, type PlayerSurvivorNumbers } from "@/lib/admin-games";
import { comingSoon } from "@/lib/games";
import { reportIfTechnical } from "@/lib/server/error-report";
import { listTournaments, loadState } from "@/lib/server/player-survivor/store";
import { adminPronostici } from "@/lib/server/pronostico";
import { adminDetail } from "@/lib/server/survivor/admin";
import { listTournamentRows } from "@/lib/server/survivor/store";
import type { Competition } from "@/lib/survivor/competition";

// I giochi a turni visti dall'admin: solo letture. Contano i tornei veri e aperti, mai quelli di prova.

const attempt = <T,>(where: string, read: Promise<T>): Promise<T | null> => read.catch((error: unknown) => {
  reportIfTechnical(where, error);
  return null;
});

async function survivorViews(competition: Competition) {
  const rows = await listTournamentRows(competition);
  return Promise.all(rows.filter((row) => !row.is_test && row.status === "open").map((row) => adminDetail(row.id)));
}

async function playerSurvivorViews(now: number): Promise<PlayerSurvivorNumbers[]> {
  const rows = (await listTournaments()).filter((row) => !row.is_test && row.status === "open");
  return Promise.all(rows.map(async (row) => {
    const state = await loadState(row.id);
    const turn = state.turns.find((item) => !item.settled_at) ?? null;
    return {
      turn: turn ? {
        number: turn.number,
        closed: Boolean(turn.locked_at) || new Date(turn.deadline_at).getTime() <= now,
        deadline: new Date(turn.deadline_at).getTime(),
      } : null,
      entries: state.entries.map((entry) => ({
        alive: entry.status === "alive",
        picked: turn ? state.picks.filter((pick) => pick.turn_id === turn.id && pick.entry_id === entry.id).length : 0,
      })),
    };
  }));
}

/** Survivor, Last Man Standing e Player Survivor. `failed` = almeno uno non si è letto. */
export async function loadTurnGames(now = Date.now()): Promise<{ games: GameSummary[]; failed: boolean }> {
  const [serieA, premier, players, pronostici] = await Promise.all([
    attempt("Admin: numeri di Survivor", survivorViews("serie-a")),
    attempt("Admin: numeri di Last Man Standing", survivorViews("premier")),
    attempt("Admin: numeri di Player Survivor", playerSurvivorViews(now)),
    attempt("Admin: gioco bonus", adminPronostici(now)),
  ]);
  const survivor = (game: "survivor" | "lms", competition: Competition, views: Awaited<ReturnType<typeof survivorViews>> | null): GameSummary => {
    if (!views) return { game, status: "Dati non disponibili", tiles: [], todos: [] };
    const summary = survivorSummary(game, views, now);
    // Un gioco «Coming soon» non ha niente da pubblicare.
    const todo = pronostici?.ready && !comingSoon(game)
      ? pronosticoTodo(game, pronostici.items.filter((item) => item.competition === competition), pronostici.matches[competition].length, now)
      : null;
    return todo ? { ...summary, todos: [...summary.todos, todo] } : summary;
  };
  return {
    games: [
      survivor("survivor", "serie-a", serieA),
      survivor("lms", "premier", premier),
      players ? playerSurvivorSummary(players, now) : { game: "player-survivor", status: "Dati non disponibili", tiles: [], todos: [] },
    ],
    failed: !serieA || !premier || !players,
  };
}
