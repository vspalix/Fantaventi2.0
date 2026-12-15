// Player Survivor: ciò che si vede e ciò che si scrive. Le regole stanno in lib/player-survivor.
import { randomUUID } from "node:crypto";
import { choiceProblem, hasFourth, pickOutcome, winnersAfter, type Choice, type Outcome } from "@/lib/player-survivor/rules";
import { inChunks } from "@/lib/server/read-all";
import { heldRow, loadRealMatches } from "@/lib/server/survivor/store";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { turnDeadline } from "@/lib/survivor/rules";
import { readTurn } from "./read";
import { fail, listTournaments, loadNames, loadState, loadWeek, matchOf, must, type State, type TournamentRow, type TurnRow, type Week } from "./store";

const now = () => new Date().toISOString();

/** Il turno in corso: il primo non ancora calcolato. */
const openTurn = (state: State) => state.turns.find((turn) => !turn.settled_at) ?? null;

function isClosed(state: State, turn: TurnRow, time = Date.now()) {
  return Boolean(turn.locked_at) || (!state.tournament.is_test && new Date(turn.deadline_at).getTime() <= time);
}

function fourthFor(state: State, entryId: string, turn: TurnRow) {
  const previous = state.turns.find((item) => item.number === turn.number - 1);
  return Boolean(previous) && hasFourth(state.picks.filter((pick) => pick.entry_id === entryId && pick.turn_id === previous!.id));
}

const usedBefore = (state: State, entryId: string, turnId: string) =>
  new Set(state.picks.filter((pick) => pick.entry_id === entryId && pick.turn_id !== turnId).map((pick) => pick.player_id));

/** Il risultato di ogni scelta di un turno, con i dati letti finora. */
function judge(state: State, week: Week, turn: TurnRow, pick: { slot: number; player_id: string }): Outcome {
  const player = week.players.get(pick.player_id);
  const stat = state.results.find((row) => row.turn_id === turn.id && row.player_id === pick.player_id) ?? null;
  // Una riga scritta (anche a mano) vale più dello stato della partita.
  const match = stat ? "played" : player && matchOf(week, player.clubId) ? "pending" : "none";
  return pickOutcome(pick.slot, match, stat);
}

function opponent(week: Week, clubId: string) {
  const match = matchOf(week, clubId);
  if (!match) return null;
  const home = match.home_club_id === clubId;
  return `${home ? "in casa con" : "in trasferta a"} ${week.clubs.get(home ? match.away_club_id : match.home_club_id) ?? "?"}`;
}

// ---------- Giocatore ----------

export async function playerScreen(userId: string, superAdmin: boolean, wanted: string | null) {
  const visible = (await listTournaments()).filter((row) => row.status !== "draft" && (!row.is_test || superAdmin));
  const row = visible.find((item) => item.id === wanted) ?? visible.find((item) => item.status === "open") ?? visible[0];
  const tournaments = visible.map((item) => ({ id: item.id, name: item.name, isTest: item.is_test }));
  if (!row) return { tournaments, view: null };

  const state = await loadState(row.id);
  const turn = openTurn(state) ?? state.turns.at(-1) ?? null;
  const entry = state.entries.find((item) => item.user_id === userId) ?? null;
  // I nomi dei turni passati: chi ha cambiato squadra può non essere nel listone di oggi.
  const burnt = entry && turn ? usedBefore(state, entry.id, turn.id) : new Set<string>();
  // Settimana e nomi non dipendono tra loro: si leggono insieme.
  const [week, names, pastNames] = await Promise.all([
    turn ? loadWeek(row.season_id, turn.gameweek_id) : null,
    loadNames(state.entries.map((item) => item.user_id)),
    namesOfPlayers([...burnt]),
  ]);
  const closed = turn ? isClosed(state, turn) : true;
  const playerName = (id: string) => week?.players.get(id)?.name ?? "?";

  const history = entry ? state.turns.filter((item) => item.settled_at).map((item) => ({
    number: item.number,
    picks: state.picks.filter((pick) => pick.turn_id === item.id && pick.entry_id === entry.id)
      .sort((a, b) => a.slot - b.slot).map((pick) => ({ playerId: pick.player_id, outcome: pick.outcome })),
  })) : [];

  return {
    tournaments,
    view: {
      id: row.id,
      name: row.name,
      isTest: row.is_test,
      status: row.status,
      alive: state.entries.filter((item) => item.status === "alive").length,
      entrants: state.entries.length,
      winners: row.winners?.map((id) => names.get(state.entries.find((item) => item.id === id)?.user_id ?? "") ?? "Giocatore") ?? null,
      canEnter: !entry && row.status === "open" && state.turns.length === 1 && Boolean(turn) && !closed,
      turn: turn && week ? { number: turn.number, matchday: week.number, deadline: turn.deadline_at, closed, settled: Boolean(turn.settled_at) } : null,
      me: entry && turn && week ? {
        alive: entry.status === "alive",
        winner: Boolean(row.winners?.includes(entry.id)),
        eliminatedTurn: entry.eliminated_turn,
        fourth: fourthFor(state, entry.id, turn),
        picks: state.picks.filter((pick) => pick.turn_id === turn.id && pick.entry_id === entry.id).sort((a, b) => a.slot - b.slot)
          .map((pick) => ({ slot: pick.slot, playerId: pick.player_id, name: playerName(pick.player_id), outcome: closed ? (turn.settled_at ? pick.outcome : judge(state, week, turn, pick)) : "pending" as Outcome })),
        history: history.map((item) => ({ number: item.number, picks: item.picks.map((pick) => ({ name: pastNames.get(pick.playerId) ?? playerName(pick.playerId), outcome: pick.outcome })) })),
      } : null,
      // Le scelte degli altri si vedono solo a turno chiuso.
      board: turn && week && closed ? state.entries.map((item) => ({
        name: names.get(item.user_id) ?? "Giocatore",
        alive: item.status === "alive",
        picks: state.picks.filter((pick) => pick.turn_id === turn.id && pick.entry_id === item.id).sort((a, b) => a.slot - b.slot).map((pick) => playerName(pick.player_id)),
      })).sort((a, b) => Number(b.alive) - Number(a.alive) || a.name.localeCompare(b.name, "it")) : null,
      // Chi si può scegliere, solo finché si può scegliere.
      pool: entry?.status === "alive" && turn && week && !closed && row.status === "open"
        ? [...week.players.values()].filter((player) => !burnt.has(player.id) && matchOf(week, player.clubId))
          .map((player) => ({ id: player.id, name: player.name, role: player.role, club: week.clubs.get(player.clubId) ?? "?", match: opponent(week, player.clubId)! }))
          .sort((a, b) => a.name.localeCompare(b.name, "it"))
        : [],
    },
  };
}

async function namesOfPlayers(ids: string[]) {
  const db = createAdminSupabase();
  const names = new Map<string, string>();
  for (const chunk of inChunks(ids)) {
    const rows = must(await db.from("players").select("id, full_name").in("id", chunk)) as { id: string; full_name: string }[];
    for (const row of rows) names.set(row.id, row.full_name);
  }
  return names;
}

async function openState(tournamentId: string, superAdmin: boolean) {
  const state = await loadState(tournamentId);
  if (state.tournament.status !== "open" || (state.tournament.is_test && !superAdmin)) throw fail("Torneo non disponibile.", 404);
  const turn = openTurn(state);
  if (!turn || isClosed(state, turn)) throw fail("Le scelte di questo turno sono chiuse.");
  return { state, turn };
}

export async function enter(userId: string, superAdmin: boolean, tournamentId: string) {
  const { state, turn } = await openState(tournamentId, superAdmin);
  if (state.entries.some((entry) => entry.user_id === userId)) return;
  if (turn.number !== 1) throw fail("Il torneo è già iniziato: non si entra più.");
  const db = createAdminSupabase();
  const { error } = await db.from("ps_entries").insert({ id: randomUUID(), tournament_id: tournamentId, user_id: userId, status: "alive", eliminated_turn: null, created_at: now() });
  // Doppio tocco: si è già dentro.
  if (error && !/duplicate key|23505/i.test(error.message)) must({ data: null, error });
}

export async function savePicks(userId: string, superAdmin: boolean, tournamentId: string, choices: Choice[]) {
  const { state, turn } = await openState(tournamentId, superAdmin);
  const entry = state.entries.find((item) => item.user_id === userId);
  if (!entry) throw fail("Prima entra nel torneo.");
  if (entry.status !== "alive") throw fail("Sei fuori dal torneo.");
  const week = await loadWeek(state.tournament.season_id, turn.gameweek_id);
  const pool = new Map([...week.players.values()].map((player) => [player.id, { role: player.role, playing: Boolean(matchOf(week, player.clubId)) }]));
  const problem = choiceProblem(choices, fourthFor(state, entry.id, turn), pool, usedBefore(state, entry.id, turn.id));
  if (problem) throw fail(problem);
  const db = createAdminSupabase();
  must(await db.from("ps_picks").delete().eq("entry_id", entry.id).eq("turn_id", turn.id));
  must(await db.from("ps_picks").insert(choices.map((choice) => ({ id: randomUUID(), entry_id: entry.id, turn_id: turn.id, slot: choice.slot, player_id: choice.playerId, outcome: "pending" }))));
}

// ---------- Admin ----------

/** La prima partita della giornata, rinviate escluse; senza partite vale la chiusura di FantaVenti. */
async function weekDeadline(gameweek: { id: string; deadline_at: string }) {
  const matches = await loadRealMatches([gameweek.id]);
  return turnDeadline(matches.map((match) => ({ kickoffAt: new Date(match.kickoff_at).getTime(), held: heldRow(match) }))) ?? new Date(gameweek.deadline_at).getTime();
}

type Gameweek = { id: string; number: number; deadline_at: string };

async function gameweeks(seasonId: string) {
  const db = createAdminSupabase();
  return must(await db.from("gameweeks").select("id, number, deadline_at").eq("season_id", seasonId).order("number")) as Gameweek[];
}

async function addTurn(tournament: TournamentRow, number: number, gameweek: Gameweek) {
  const db = createAdminSupabase();
  must(await db.from("ps_turns").insert({ id: randomUUID(), tournament_id: tournament.id, number, gameweek_id: gameweek.id, deadline_at: new Date(await weekDeadline(gameweek)).toISOString(), locked_at: null, settled_at: null }));
}

async function currentSeason() {
  const db = createAdminSupabase();
  const rows = must(await db.from("seasons").select("id, code, status, is_sandbox").order("starts_on", { ascending: false })) as { id: string; status: string; is_sandbox: boolean | null }[];
  const real = rows.filter((row) => !row.is_sandbox);
  const season = real.find((row) => row.status === "active") ?? real[0];
  if (!season) throw fail("Nessuna stagione trovata.");
  return season.id;
}

export type AdminAction =
  | { action: "create"; name: string; startMatchday: number; isTest: boolean }
  | { action: "open" | "delete" | "lock" | "settle"; id: string; force?: boolean }
  | { action: "read"; id: string; again?: boolean }
  | { action: "correct"; id: string; playerId: string; goals: number; cards: number; shots: number };

export async function runAdminAction(input: AdminAction): Promise<{ id: string | null; note: string }> {
  const db = createAdminSupabase();
  if (input.action === "create") {
    const name = String(input.name ?? "").trim().slice(0, 60);
    const start = Number(input.startMatchday);
    if (!name) throw fail("Dai un nome al torneo.", 400);
    if (!Number.isInteger(start) || start < 1 || start > 38) throw fail("La giornata va da 1 a 38.", 400);
    const id = randomUUID();
    must(await db.from("ps_tournaments").insert({ id, season_id: await currentSeason(), name, start_matchday: start, is_test: Boolean(input.isTest), status: "draft", winners: null, created_at: now() }));
    return { id, note: "Torneo creato in bozza." };
  }

  const state = await loadState(input.id);
  const tournament = state.tournament;
  if (input.action === "open") {
    if (tournament.status !== "draft") throw fail("Il torneo è già aperto.");
    const week = (await gameweeks(tournament.season_id)).find((item) => item.number === tournament.start_matchday);
    if (!week) throw fail("Quella giornata non c'è in calendario.");
    if (!tournament.is_test && (await weekDeadline(week)) <= Date.now()) throw fail("Quella giornata è già iniziata.");
    if (state.turns.length === 0) await addTurn(tournament, 1, week);
    must(await db.from("ps_tournaments").update({ status: "open" }).eq("id", tournament.id));
    return { id: tournament.id, note: "Torneo aperto." };
  }
  if (input.action === "delete") {
    if (!tournament.is_test && tournament.status !== "draft") throw fail("Si cancellano solo le bozze e i tornei di prova.");
    must(await db.from("ps_tournaments").delete().eq("id", tournament.id));
    return { id: null, note: "Torneo cancellato." };
  }

  const turn = openTurn(state);
  if (tournament.status !== "open" || !turn) throw fail("Non c'è un turno in corso.");
  if (input.action === "lock") {
    must(await db.from("ps_turns").update({ locked_at: turn.locked_at ?? now() }).eq("id", turn.id));
    return { id: tournament.id, note: "Scelte chiuse." };
  }
  if (!isClosed(state, turn)) throw fail("Prima le scelte devono essere chiuse.");

  if (input.action === "read") {
    const { read, waiting } = await readTurn(state, turn, Boolean(input.again));
    return { id: tournament.id, note: `Letti ${read} calciatori${waiting ? `, ${waiting} ancora in attesa della partita` : ""}.` };
  }
  if (input.action === "correct") {
    const values = [input.goals, input.cards, input.shots].map(Number);
    if (!values.every((value) => Number.isInteger(value) && value >= 0 && value <= 30)) throw fail("Numeri non validi.", 400);
    if (!state.picks.some((pick) => pick.turn_id === turn.id && pick.player_id === input.playerId)) throw fail("Calciatore non scelto in questo turno.", 400);
    const [goals, cards, shots] = values;
    must(await db.from("ps_results").upsert({ turn_id: turn.id, player_id: input.playerId, found: true, goals, cards, shots, source: "manual", read_at: now() }, { onConflict: "turn_id,player_id" }));
    return { id: tournament.id, note: "Correzione salvata." };
  }

  // Calcolo del turno.
  const week = await loadWeek(tournament.season_id, turn.gameweek_id);
  const mine = state.picks.filter((pick) => pick.turn_id === turn.id);
  const judged = new Map(mine.map((pick) => [pick.id, judge(state, week, turn, pick)]));
  if ([...judged.values()].includes("pending")) throw fail("Mancano ancora i dati di qualche calciatore: leggi di nuovo o scrivili a mano.");
  const unknown = state.results.filter((row) => row.turn_id === turn.id && !row.found).length;
  if (unknown > 0 && !input.force) throw fail(`${unknown} calciatori non risultano nella partita: controllali, poi conferma il calcolo.`, 412);

  for (const outcome of ["hit", "miss"] as const) {
    for (const chunk of inChunks(mine.filter((pick) => judged.get(pick.id) === outcome).map((pick) => pick.id))) {
      must(await db.from("ps_picks").update({ outcome }).in("id", chunk));
    }
  }
  const playing = state.entries.filter((entry) => entry.status === "alive");
  const alive = playing.filter((entry) => mine.some((pick) => pick.entry_id === entry.id && judged.get(pick.id) === "hit")).map((entry) => entry.id);
  const out = playing.map((entry) => entry.id).filter((id) => !alive.includes(id));
  for (const chunk of inChunks(out)) must(await db.from("ps_entries").update({ status: "out", eliminated_turn: turn.number }).in("id", chunk));
  must(await db.from("ps_turns").update({ settled_at: now(), locked_at: turn.locked_at ?? now() }).eq("id", turn.id));

  const winners = winnersAfter(state.entries.length, alive, out);
  const weeks = (await gameweeks(tournament.season_id)).filter((item) => item.number > week.number);
  let next: Gameweek | undefined;
  for (const item of weeks) {
    // Nei tornei veri si salta alla prima giornata non ancora iniziata.
    if (tournament.is_test || (await weekDeadline(item)) > Date.now()) {
      next = item;
      break;
    }
  }
  if (winners || !next) {
    must(await db.from("ps_tournaments").update({ status: "finished", winners: winners ?? alive }).eq("id", tournament.id));
    return { id: tournament.id, note: "Turno calcolato: torneo finito." };
  }
  await addTurn(tournament, turn.number + 1, next);
  return { id: tournament.id, note: `Turno calcolato: ${alive.length} in gioco, ${out.length} fuori.` };
}

export async function adminDetail(id: string) {
  const state = await loadState(id);
  const turn = openTurn(state) ?? state.turns.at(-1) ?? null;
  const week = turn ? await loadWeek(state.tournament.season_id, turn.gameweek_id) : null;
  const names = await loadNames(state.entries.map((entry) => entry.user_id));
  const mine = turn ? state.picks.filter((pick) => pick.turn_id === turn.id) : [];
  const chosen = [...new Set(mine.map((pick) => pick.player_id))].map((playerId) => {
    const player = week?.players.get(playerId);
    const stat = state.results.find((row) => row.turn_id === turn!.id && row.player_id === playerId) ?? null;
    return {
      playerId,
      name: player?.name ?? "?",
      club: player ? week!.clubs.get(player.clubId) ?? "?" : "?",
      role: player?.role ?? "MID",
      held: !player || !matchOf(week!, player.clubId),
      stat: stat ? { found: stat.found, goals: stat.goals, cards: stat.cards, shots: stat.shots, manual: stat.source === "manual" } : null,
      times: mine.filter((pick) => pick.player_id === playerId).length,
    };
  }).sort((a, b) => a.club.localeCompare(b.club, "it") || a.name.localeCompare(b.name, "it"));
  return {
    id,
    name: state.tournament.name,
    isTest: state.tournament.is_test,
    status: state.tournament.status,
    startMatchday: state.tournament.start_matchday,
    turn: turn && week ? { number: turn.number, matchday: week.number, deadline: turn.deadline_at, closed: isClosed(state, turn), settled: Boolean(turn.settled_at) } : null,
    entries: state.entries.map((entry) => ({
      name: names.get(entry.user_id) ?? "Giocatore",
      alive: entry.status === "alive",
      eliminatedTurn: entry.eliminated_turn,
      picked: mine.filter((pick) => pick.entry_id === entry.id).length,
    })),
    chosen,
  };
}

export async function adminList() {
  return {
    tournaments: (await listTournaments()).map((row) => ({ id: row.id, name: row.name, isTest: row.is_test, status: row.status, startMatchday: row.start_matchday })),
  };
}

export type PlayerScreen = Awaited<ReturnType<typeof playerScreen>>;
export type AdminDetail = Awaited<ReturnType<typeof adminDetail>>;
export type AdminList = Awaited<ReturnType<typeof adminList>>;
