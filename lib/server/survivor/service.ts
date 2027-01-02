// Survivor e Last Man Standing: tutto ciò che scrive. Le regole stanno in lib/survivor, qui si salvano.
import { randomBytes, randomUUID } from "node:crypto";
import { after } from "next/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import {
  choiceChecker,
  choiceProblem,
  currentTurn,
  cycleFor,
  heldClubs,
  lastSettledTurn,
  NO_DEADLINE,
  rebuyCheck,
  missingPicks,
  settlement,
  startsAt,
  turnClosed,
  verdict,
  type Result,
  type Snapshot,
} from "@/lib/survivor/engine";
import { reportError } from "@/lib/server/error-report";
import { forgetShared, SHARED_TAGS } from "@/lib/server/shared-cache";
import { alertSurvivorEntry } from "@/lib/server/telegram-alert";
import { sendPushToUsers } from "@/lib/server/web-push";
import { premierRows, syncPremierIfDue } from "@/lib/server/premier";
import { COMPETITIONS, competitionOf, premierSeason, type Competition } from "@/lib/survivor/competition";
import { comingSoon } from "@/lib/games";
import { readArchivedTournaments, readGamePay, setTournamentArchived } from "@/lib/server/platform-settings";
import { bonusWaitsForPremier } from "@/lib/server/pronostico";
import { beforeStart, isReferralSlot, nextPaidSlot, nextReferralSlot, referralUnlocks, turnDeadline } from "@/lib/survivor/rules";
import { boardView, pathHistory } from "@/lib/survivor/board";
import { codeKey, isReadableCode, nextCode } from "@/lib/survivor/invite";
import { readAllRows } from "@/lib/server/read-all";
import { inviteOf } from "@/lib/survivor/labels";
import { skyLiveScores } from "@/lib/server/sky-live";
import { skyTurns, withSkyScores } from "@/lib/survivor/sky";
import { playerView } from "@/lib/survivor/views";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { remembered } from "./screen-cache";
import { ambassadorScreen, ambassadorStatusOf } from "./ambassador";
import { recordVenueInvite, reservedCodes, venueByCode } from "./venues";
import { fail, heldRow, listTournamentRows, loadClubs, loadRealMatches, loadSnapshot, movedMatches, must } from "./store";

const SEASON_LAST_MATCHDAY = 38;
const iso = (time: number) => new Date(time).toISOString();

/** Con centinaia di percorsi gli elenchi di codici vanno spezzati: l'indirizzo ha un limite. */
async function inChunks(ids: string[], write: (chunk: string[]) => PromiseLike<{ error: { message: string } | null }>) {
  for (let from = 0; from < ids.length; from += 100) {
    const { error } = await write(ids.slice(from, from + 100));
    must({ data: null, error });
  }
}

async function logEvent(tournamentId: string, kind: string, actorId: string | null, pathId: string | null = null, detail: Record<string, unknown> = {}) {
  const db = createAdminSupabase();
  must(await db.from("survivor_events").insert({ tournament_id: tournamentId, path_id: pathId, actor_id: actorId, kind, detail }));
}

function playerRow(tournamentId: string, userId: string | null, nickname: string | null, now: number) {
  return {
    id: randomUUID(),
    tournament_id: tournamentId,
    user_id: userId,
    nickname,
    invite_code: randomBytes(5).toString("hex").toUpperCase(),
    entered_at: iso(now),
  };
}

export async function addPlayer(tournamentId: string, userId: string | null, nickname: string | null, now: number) {
  const db = createAdminSupabase();
  const row = playerRow(tournamentId, userId, nickname, now);
  must(await db.from("survivor_players").insert(row));
  return row.id;
}

/** `claimed`: il percorso gioca già. Quelli a pagamento di un torneo vero partono da «Ho pagato». */
function pathRow(playerId: string, slot: number, now: number, claimed = true) {
  return {
    id: randomUUID(),
    player_id: playerId,
    slot,
    origin: isReferralSlot(slot) ? "referral" : "paid",
    status: "alive",
    eliminated_turn: null,
    // La vita da referral è gratis: nasce già a posto.
    paid: isReferralSlot(slot),
    paid_at: isReferralSlot(slot) ? iso(now) : null,
    excluded_at: null,
    claimed_at: claimed ? iso(now) : null,
    created_at: iso(now),
  };
}

/** `false` se il posto era già occupato (doppio tocco). */
async function addPath(playerId: string, slot: number, now: number, claimed = true) {
  const db = createAdminSupabase();
  const { error } = await db.from("survivor_paths").insert(pathRow(playerId, slot, now, claimed));
  if (!error) return true;
  if (/duplicate key|23505/i.test(error.message)) return false;
  must({ data: null, error });
  return false;
}

// ---------- Torneo e turni ----------

type SeasonWeek = { number: number; gameweekId: string | null; deadline: number; matches: { kickoffAt: number; held: boolean }[] };
type RealSource = { seasonId: string; competition?: Competition; premierSeason?: string | null };

/** Le giornate del campionato del torneo, con le loro partite. */
async function seasonWeeks(source: RealSource, startMatchday: number): Promise<SeasonWeek[]> {
  const wanted = (number: number) => number >= startMatchday && number <= SEASON_LAST_MATCHDAY;
  if (source.competition === "premier") {
    const rows = (await premierRows(source.premierSeason ?? "")).filter((row) => wanted(row.matchday));
    return [...new Set(rows.map((row) => row.matchday))].sort((a, b) => a - b).map((number) => {
      const matches = rows.filter((row) => row.matchday === number).map((row) => ({ kickoffAt: Date.parse(row.kickoff_at), held: row.admin_held ?? row.held }));
      return { number, gameweekId: null, deadline: Math.min(...matches.map((match) => match.kickoffAt)), matches };
    });
  }
  const db = createAdminSupabase();
  const weeks = (must(await db.from("gameweeks").select("id, number, deadline_at").eq("season_id", source.seasonId).order("number")) as { id: string; number: number; deadline_at: string }[])
    .filter((week) => wanted(week.number));
  const matches = await loadRealMatches(weeks.map((week) => week.id));
  const moved = movedMatches(matches);
  return weeks.map((week) => ({
    number: week.number,
    gameweekId: week.id,
    deadline: new Date(week.deadline_at).getTime(),
    matches: matches.filter((match) => match.gameweek_id === week.id).map((match) => ({ kickoffAt: new Date(match.kickoff_at).getTime(), held: heldRow(match) || moved.has(match.id) })),
  }));
}

/** Crea i turni dalle giornate di campionato e aggiorna le chiusure di quelli ancora aperti. */
async function syncRealTurns(tournamentId: string, source: RealSource, startMatchday: number) {
  const db = createAdminSupabase();
  const weeks = await seasonWeeks(source, startMatchday);
  const existing = must(await db.from("survivor_turns").select("*").eq("tournament_id", tournamentId)) as { id: string; gameweek_id: string | null; matchday?: number | null; deadline_at: string; locked_at: string | null }[];
  const byWeek = new Map(existing.map((turn) => [turn.gameweek_id ?? turn.matchday, turn]));
  const missing: Record<string, unknown>[] = [];
  for (const week of weeks) {
    const deadline = iso(turnDeadline(week.matches) ?? week.deadline);
    const turn = byWeek.get(week.gameweekId ?? week.number);
    if (!turn) {
      // La colonna «matchday» si scrive solo per la Premier, che non ha le giornate di FantaVenti.
      const own = week.gameweekId ? {} : { matchday: week.number };
      missing.push({ id: randomUUID(), tournament_id: tournamentId, number: week.number - startMatchday + 1, gameweek_id: week.gameweekId, ...own, deadline_at: deadline, locked_at: null, settled_at: null });
    } else if (!turn.locked_at && new Date(turn.deadline_at).getTime() !== new Date(deadline).getTime()) {
      must(await db.from("survivor_turns").update({ deadline_at: deadline }).eq("id", turn.id));
    }
  }
  if (missing.length > 0) must(await db.from("survivor_turns").insert(missing));
}

function shuffled<T>(items: T[]) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/** Un turno di prova: partite inventate tra i 20 club. */
async function createTestTurn(tournamentId: string, seasonId: string, competition: Competition, number: number) {
  const db = createAdminSupabase();
  const clubs = shuffled(await loadClubs(seasonId, competition));
  const turnId = randomUUID();
  must(await db.from("survivor_turns").insert({ id: turnId, tournament_id: tournamentId, number, gameweek_id: null, deadline_at: iso(NO_DEADLINE), locked_at: null, settled_at: null }));
  const matches = Array.from({ length: Math.floor(clubs.length / 2) }, (_, index) => ({
    id: randomUUID(),
    turn_id: turnId,
    position: index + 1,
    home_club_id: clubs[index * 2].id,
    away_club_id: clubs[index * 2 + 1].id,
    home_goals: null,
    away_goals: null,
    held: false,
  }));
  must(await db.from("survivor_test_matches").insert(matches));
}

export async function createTournament(actorId: string, input: { name: string; isTest: boolean; seasonId: string; startMatchday: number | null; competition?: Competition }, now = Date.now()) {
  const competition = input.competition ?? "serie-a";
  const name = input.name.trim().slice(0, 60);
  if (!name) throw fail("Dai un nome al torneo.", 400);
  const db = createAdminSupabase();
  const id = randomUUID();
  must(await db.from("survivor_tournaments").insert({
    id,
    season_id: input.seasonId,
    // Le due colonne si scrivono solo per la Premier: Survivor funziona anche senza.
    ...(competition === "premier" ? { competition, premier_season: premierSeason(now) } : {}),
    name,
    start_matchday: input.isTest ? null : input.startMatchday,
    // Il torneo di prova è subito giocabile, quello vero resta in bozza finché non lo apri.
    status: input.isTest ? "open" : "draft",
    prize_text: "",
    is_test: input.isTest,
    result: null,
    created_at: iso(now),
  }));
  if (input.isTest) await createTestTurn(id, input.seasonId, competition, 1);
  await logEvent(id, "tournament.created", actorId);
  return id;
}

export async function updateTournament(actorId: string, id: string, input: { name?: string; prizeText?: string; startMatchday?: number | null }, now = Date.now()) {
  const snapshot = await loadSnapshot(id);
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = input.name.trim().slice(0, 60);
    if (!name) throw fail("Dai un nome al torneo.", 400);
    patch.name = name;
  }
  if (input.prizeText !== undefined) patch.prize_text = input.prizeText.trim().slice(0, 300);
  if (input.startMatchday !== undefined && input.startMatchday !== snapshot.tournament.startMatchday) {
    if (snapshot.tournament.isTest) throw fail("Il torneo di prova non usa le giornate vere.");
    if (snapshot.tournament.status !== "draft") throw fail("La giornata di partenza si cambia solo in bozza.");
    patch.start_matchday = input.startMatchday;
  }
  if (Object.keys(patch).length === 0) return;
  const db = createAdminSupabase();
  must(await db.from("survivor_tournaments").update(patch).eq("id", id));
  await logEvent(id, "tournament.updated", actorId, null, { at: iso(now) });
}

/** Apre le iscrizioni: da qui il torneo lo vedono tutti. */
export async function openTournament(actorId: string, id: string, now = Date.now()) {
  const snapshot = await loadSnapshot(id);
  const { tournament } = snapshot;
  if (tournament.status !== "draft") throw fail("Il torneo è già aperto.");
  const db = createAdminSupabase();
  if (!tournament.isTest) {
    const start = tournament.startMatchday;
    if (!start) throw fail("Scegli prima la giornata di partenza.", 400);
    if (tournament.competition === "premier") await syncPremierIfDue(now);
    await syncRealTurns(id, tournament, start);
    const first = (await loadSnapshot(id)).turns.find((turn) => turn.number === 1);
    if (!first || first.matches.length === 0 || now >= first.deadlineAt) {
      // Niente turni lasciati a metà: si potrà scegliere un'altra giornata.
      must(await db.from("survivor_turns").delete().eq("tournament_id", id));
      throw fail("Quella giornata è già iniziata o non ha ancora il calendario: scegline una successiva.", 400);
    }
  }
  must(await db.from("survivor_tournaments").update({ status: "open" }).eq("id", id));
  await logEvent(id, "tournament.opened", actorId);
}

export async function deleteTournament(id: string) {
  const snapshot = await loadSnapshot(id);
  if (!snapshot.tournament.isTest && snapshot.tournament.status !== "draft" && snapshot.players.length > 0) {
    throw fail("Un torneo vero con giocatori non si cancella.");
  }
  const db = createAdminSupabase();
  must(await db.from("survivor_tournaments").delete().eq("id", id));
}

/**
 * In archivio un torneo sparisce ai giocatori e resta solo nel pannello admin.
 * Se era ancora aperto si chiude senza vincitori. Una bozza non ha storia: si cancella.
 */
export async function archiveTournament(actorId: string, id: string, archived: boolean) {
  const { tournament } = await loadSnapshot(id);
  if (archived && tournament.status === "draft") throw fail("Una bozza non si archivia: cancellala.");
  if (archived && tournament.status === "open") {
    must(await createAdminSupabase().from("survivor_tournaments").update({ status: "finished", result: null }).eq("id", id));
    forgetShared(SHARED_TAGS.survivorEntry);
  }
  await setTournamentArchived(actorId, id, archived);
  await logEvent(id, archived ? "tournament.archived" : "tournament.restored", actorId, null);
}

async function finish(tournamentId: string, result: Result, actorId: string | null) {
  const db = createAdminSupabase();
  must(await db.from("survivor_tournaments").update({ status: "finished", result }).eq("id", tournamentId));
  await logEvent(tournamentId, "tournament.finished", actorId, null, result);
}

async function applySettlement(snapshot: Snapshot, turnId: string, plan: NonNullable<ReturnType<typeof settlement>>, now: number) {
  const db = createAdminSupabase();
  const turn = snapshot.turns.find((item) => item.id === turnId)!;
  for (const outcome of ["won", "lost", "postponed"] as const) {
    const ids = plan.outcomes.filter((item) => item.outcome === outcome).map((item) => item.pickId);
    await inChunks(ids, (chunk) => db.from("survivor_picks").update({ outcome }).in("id", chunk));
  }
  if (plan.eliminated.length > 0) {
    await inChunks(plan.eliminated, (chunk) => db.from("survivor_paths").update({ status: "out", eliminated_turn: turn.number }).in("id", chunk).eq("status", "alive"));
    // Eventuali scelte rimaste nei turni dopo non devono consumare squadre.
    const later = snapshot.turns.filter((item) => item.number > turn.number).map((item) => item.id);
    if (later.length > 0) await inChunks(plan.eliminated, (chunk) => db.from("survivor_picks").delete().in("path_id", chunk).in("turn_id", later));
  }
  // Per ultimo: se qualcosa si interrompe prima, il giro successivo riprova.
  must(await db.from("survivor_turns").update({ settled_at: iso(now), locked_at: iso(turn.lockedAt ?? turn.deadlineAt) }).eq("id", turn.id));
  await logEvent(snapshot.tournament.id, "turn.settled", null, null, { turn: turn.number, eliminated: plan.eliminated.length });
}

/**
 * A scelte aperte annota quali partite sono rinviate: alla chiusura chi è rimasto su una di queste
 * riceve la squadra d'ufficio. Chi l'aveva scelta viene avvisato subito.
 */
async function noteHeld(snapshot: Snapshot, now: number) {
  const turn = currentTurn(snapshot);
  if (snapshot.tournament.status !== "open" || !turn || turnClosed(turn, now)) return;
  const held = heldClubs(turn).sort();
  const before = new Set(turn.heldSeen ?? []);
  if (held.length === before.size && held.every((id) => before.has(id))) return;
  await logEvent(snapshot.tournament.id, "turn.held", null, null, { turnId: turn.id, clubIds: held });
  turn.heldSeen = held;

  const added = new Set(held.filter((id) => !before.has(id)));
  const pathIds = new Set(snapshot.picks.filter((pick) => pick.turnId === turn.id && added.has(pick.clubId)).map((pick) => pick.pathId));
  const playerIds = new Set(snapshot.paths.filter((path) => pathIds.has(path.id) && path.status === "alive" && !path.excluded).map((path) => path.playerId));
  const userIds = snapshot.players.flatMap((player) => (playerIds.has(player.id) && player.userId ? [player.userId] : []));
  if (userIds.length === 0) return;
  const game = COMPETITIONS[snapshot.tournament.competition ?? "serie-a"];
  await sendPushToUsers(userIds, {
    title: game.name,
    body: "La partita della squadra che hai scelto è rinviata: scegline un'altra prima della chiusura.",
    english: { title: game.name, body: "The match of the team you picked is postponed: pick another one before picks close." },
    url: game.path,
  }).catch((error: unknown) => reportError("Avviso partita rinviata Survivor", error));
}

/** Dopo un rinvio segnato a mano: annota subito in tutti i tornei veri aperti, senza aspettare la sveglia. */
export async function noteHeldMatches(now = Date.now()) {
  const open = (await listTournamentRows()).filter((row) => row.status === "open" && !row.is_test);
  for (const row of open) await noteHeld(await loadSnapshot(row.id), now);
}

/**
 * Porta avanti un torneo: chiude i turni scaduti, risolve quelli con i risultati e,
 * quando c'è un vincitore, lo chiude. Si può chiamare quante volte si vuole.
 */
export async function advance(tournamentId: string, now = Date.now()) {
  const settled: number[] = [];
  let snapshot = await loadSnapshot(tournamentId);
  const { tournament } = snapshot;
  if (tournament.status !== "open") return { settled };
  if (!tournament.isTest && tournament.startMatchday) {
    await syncRealTurns(tournamentId, tournament, tournament.startMatchday);
    snapshot = await loadSnapshot(tournamentId);
  }
  const db = createAdminSupabase();
  await noteHeld(snapshot, now);
  for (let guard = 0; guard <= SEASON_LAST_MATCHDAY; guard += 1) {
    const judged = verdict(snapshot, now);
    if (judged.state === "winner" || judged.state === "split") {
      await finish(tournamentId, { state: judged.state, pathIds: judged.pathIds }, null);
      break;
    }
    const turn = currentTurn(snapshot);
    if (!turn || !turnClosed(turn, now)) break;
    if (turn.lockedAt === null) {
      must(await db.from("survivor_turns").update({ locked_at: iso(turn.deadlineAt), deadline_at: iso(turn.deadlineAt) }).eq("id", turn.id));
    }
    // Chi non ha scelto riceve la prima squadra libera in ordine alfabetico.
    if (turn.matches.length > 0) {
      const autos = missingPicks(snapshot, turn);
      if (autos.length > 0) {
        must(await db.from("survivor_picks").upsert(autos.map((row) => ({
          id: snapshot.picks.find((pick) => pick.pathId === row.pathId && pick.turnId === turn.id)?.id ?? randomUUID(), path_id: row.pathId, turn_id: turn.id, club_id: row.clubId, cycle: row.cycle, outcome: "pending", saved_at: iso(now),
        })), { onConflict: "path_id,turn_id" }));
        await logEvent(tournamentId, "turn.autopick", null, null, { turn: turn.number, count: autos.length });
        snapshot = await loadSnapshot(tournamentId);
      }
    }
    // Senza partite non si giudica nessuno.
    const plan = turn.matches.length > 0 ? settlement(snapshot, turn, now) : null;
    if (!plan) break;
    await applySettlement(snapshot, turn.id, plan, now);
    settled.push(turn.number);
    if (tournament.isTest && !snapshot.turns.some((item) => item.number === turn.number + 1)) {
      await createTestTurn(tournamentId, tournament.seasonId, tournament.competition ?? "serie-a", turn.number + 1);
    }
    snapshot = await loadSnapshot(tournamentId);
  }
  return { settled };
}

export async function advanceAll(now = Date.now()) {
  // Quelli di prova li muove l'admin con i suoi tasti.
  const open = (await listTournamentRows()).filter((row) => row.status === "open" && !row.is_test);
  // La Premier si legge solo se la usa un torneo o un gioco bonus. Se Sky non risponde, gli altri vanno avanti.
  try {
    if (open.some((row) => competitionOf(row.competition) === "premier") || await bonusWaitsForPremier()) await syncPremierIfDue(now);
  } catch (error) {
    await reportError("Premier: calendario e risultati", error);
  }
  for (const row of open) await advance(row.id, now);
}

/** Rimette in gioco l'ultimo turno risolto, per correggere un risultato sbagliato. */
export async function reopenLastTurn(actorId: string, tournamentId: string) {
  const snapshot = await loadSnapshot(tournamentId);
  const turn = lastSettledTurn(snapshot);
  if (!turn) throw fail("Non c'è nessun turno da riaprire.");
  if ((await readArchivedTournaments()).includes(tournamentId)) throw fail("Il torneo è in archivio: prima toglilo da lì.");
  const db = createAdminSupabase();
  const eliminated = snapshot.paths.filter((path) => path.eliminatedTurn === turn.number).map((path) => path.id);
  await inChunks(eliminated, (chunk) => db.from("survivor_paths").update({ status: "alive", eliminated_turn: null }).in("id", chunk));
  const rebought = snapshot.rebuys.filter((rebuy) => rebuy.eliminatedTurn === turn.number).map((rebuy) => rebuy.id);
  await inChunks(rebought, (chunk) => db.from("survivor_rebuys").delete().in("id", chunk));
  must(await db.from("survivor_picks").update({ outcome: "pending" }).eq("turn_id", turn.id));
  must(await db.from("survivor_turns").update({ settled_at: null }).eq("id", turn.id));
  if (snapshot.tournament.isTest) {
    const next = snapshot.turns.find((item) => item.number === turn.number + 1);
    if (next) must(await db.from("survivor_turns").update({ locked_at: null }).eq("id", next.id));
  }
  must(await db.from("survivor_tournaments").update({ status: "open", result: null }).eq("id", tournamentId));
  await logEvent(tournamentId, "turn.reopened", actorId, null, { turn: turn.number });
}

/** Campionato finito con più giocatori vivi: l'admin li dichiara vincitori alla pari. */
export async function declareAliveWinners(actorId: string, tournamentId: string) {
  const snapshot = await loadSnapshot(tournamentId);
  const alive = snapshot.paths.filter((path) => path.status === "alive" && !path.excluded).map((path) => path.id);
  if (snapshot.tournament.status !== "open" || alive.length === 0) throw fail("Non ci sono percorsi in gioco da premiare.");
  await finish(tournamentId, { state: alive.length > 1 ? "split" : "winner", pathIds: alive }, actorId);
}

// ---------- Giocatori ----------

/** I tornei di prova li vede e li gioca solo il super admin. Se il ruolo non si legge, restano nascosti. */
const seesTests = (userId: string) => isSuperAdmin(userId).catch(() => false);

/**
 * «Entra nella competizione», con o senza il codice di chi ha invitato. Il regalo per chi ha
 * invitato si sblocca poi con «Ho pagato».
 */
export async function enterTournament(userId: string, tournamentId: string, now = Date.now(), code: string | null = null) {
  const snapshot = await loadSnapshot(tournamentId);
  if (snapshot.tournament.isTest && !(await seesTests(userId))) throw fail("Torneo non trovato.", 404);
  if (snapshot.tournament.status !== "open") throw fail("Le iscrizioni non sono aperte.");
  const game = COMPETITIONS[snapshot.tournament.competition ?? "serie-a"];
  if (comingSoon(game.game) && !(await seesTests(userId))) throw fail(`${game.name} non è ancora aperto.`);
  if (!beforeStart(now, startsAt(snapshot))) throw fail("Il torneo è già iniziato: non si può più entrare.");
  const known = snapshot.players.find((player) => player.userId === userId);
  // Chi partecipa già non diventa «invitato» dopo. Un codice sbagliato ferma tutto, così si può correggere.
  const typed = known && snapshot.paths.some((path) => path.playerId === known.id) ? "" : codeKey(code);
  const inviter = typed ? snapshot.players.find((player) => player.userId !== null && player.userId !== userId && codeKey(player.inviteCode) === typed) : undefined;
  // Se non è di un giocatore può essere il codice di un locale col QR.
  const venue = typed && !inviter ? await venueByCode(typed) : null;
  if (typed && !inviter && !venue) throw fail("Codice invito non trovato. Controllalo, oppure lascia il campo vuoto.", 400);
  if (inviter) await recordInvite(tournamentId, inviter.id, userId, now);
  if (venue) await recordVenueInvite(tournamentId, venue.id, userId, now);
  const playerId = known?.id ?? await addPlayer(tournamentId, userId, null, now);
  const mine = snapshot.paths.filter((path) => path.playerId === playerId);
  const added = mine.every((path) => isReferralSlot(path.slot)) && await addPath(playerId, 1, now, snapshot.tournament.isTest);
  await logEvent(tournamentId, "player.entered", userId);
  // Un doppio tocco non aggiunge il percorso, quindi non avvisa due volte.
  if (added && !snapshot.tournament.isTest) announceEntry(snapshot, userId, inviter?.name ?? null, venue?.name ?? null, now);
}

/** Gli account più vecchi hanno l'email solo nei dati di accesso, non nel profilo. Se non si legge, l'avviso parte senza. */
async function loginEmail(userId: string) {
  try {
    const found = await createAdminSupabase().auth.admin.getUserById(userId);
    if (found.error) throw found.error;
    return found.data.user?.email ?? null;
  } catch (error) {
    void reportError("Avviso Telegram: email del nuovo iscritto", error);
    return null;
  }
}

/** Avvisa il proprietario su Telegram dopo la risposta: chi si iscrive non aspetta, e se non parte l'iscrizione resta. */
function announceEntry(snapshot: Snapshot, userId: string, inviterName: string | null, venue: string | null, now: number) {
  const task = (async () => {
    const profile = must(await createAdminSupabase().from("profiles").select("display_name, first_name, last_name, email, phone, created_at").eq("id", userId).maybeSingle()) as { display_name: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; created_at: string | null } | null;
    // Chi era già stato invitato può entrare senza riscrivere il codice.
    const invite = snapshot.invites?.find((item) => item.inviteeUserId === userId);
    const invitedBy = inviterName ?? snapshot.players.find((player) => player.id === invite?.inviterPlayerId)?.name ?? null;
    const others = new Set(snapshot.paths.filter((path) => !path.removed && !isReferralSlot(path.slot)).map((path) => path.playerId));
    await alertSurvivorEntry({
      game: COMPETITIONS[snapshot.tournament.competition ?? "serie-a"].name,
      username: profile?.display_name || "Giocatore",
      fullName: [profile?.first_name, profile?.last_name].filter(Boolean).join(" "),
      email: profile?.email || await loginEmail(userId),
      phone: profile?.phone ?? null,
      accountAt: profile?.created_at ? new Date(profile.created_at) : null,
      total: others.size + 1,
      invitedBy,
      venue,
    }, new Date(now));
  })().catch((error: unknown) => { void reportError("Avviso Telegram: nuovo iscritto", error); });
  try {
    after(task);
  } catch {
    // Fuori da una richiesta (prove) l'invio prosegue da solo.
  }
}

/** Chi ha invitato `me` riceve il percorso regalo la prima volta che `me` preme «Ho pagato», se il torneo non è iniziato. */
async function unlockReferral(snapshot: Snapshot, me: { id: string; userId: string | null }, now: number) {
  if (!me.userId) return;
  const db = createAdminSupabase();
  const tournamentId = snapshot.tournament.id;
  const invite = must(await db.from("survivor_invites").select("id, inviter_player_id, qualified_at").eq("tournament_id", tournamentId).eq("invitee_user_id", me.userId).maybeSingle()) as { id: string; inviter_player_id: string; qualified_at: string | null } | null;
  if (!invite || invite.qualified_at) return;
  const inviter = snapshot.players.find((player) => player.id === invite.inviter_player_id);
  if (!inviter) return;
  // Chi è Ambassador non riceve percorsi: con la richiesta ancora da decidere non si segna niente.
  const ambassador = await ambassadorStatusOf(inviter.id);
  if (ambassador === "pending") return;
  if (ambassador === "approved") {
    must(await db.from("survivor_invites").update({ qualified_at: iso(now) }).eq("id", invite.id));
    return;
  }
  const inviterSlots = snapshot.paths.filter((path) => path.playerId === inviter.id).map((path) => path.slot);
  const unlocked = referralUnlocks({
    inviterUserId: inviter.userId ?? inviter.id,
    inviteeUserId: me.userId,
    inviteeEnteredAt: now,
    firstDeadline: startsAt(snapshot),
    inviterSlots,
  });
  must(await db.from("survivor_invites").update({ qualified_at: iso(now) }).eq("id", invite.id));
  const gift = unlocked ? nextReferralSlot(inviterSlots) : null;
  if (gift === null || !(await addPath(inviter.id, gift, now))) return;
  await logEvent(tournamentId, "referral.unlocked", me.userId);
  await notifyGift(snapshot, inviter.userId);
}

/** Richiesta rifiutata: tornano i regali maturati mentre era in attesa. */
export async function releaseGifts(tournamentId: string, inviterPlayerId: string, now = Date.now()) {
  const first = await loadSnapshot(tournamentId);
  if (first.tournament.status !== "open" || !beforeStart(now, startsAt(first))) return;
  for (const invite of (first.invites ?? []).filter((item) => item.inviterPlayerId === inviterPlayerId && !item.qualifiedAt)) {
    // Si rilegge ogni volta: il regalo precedente occupa un posto.
    const snapshot = await loadSnapshot(tournamentId);
    const invitee = snapshot.players.find((player) => player.userId === invite.inviteeUserId);
    const claimed = invitee && snapshot.paths.some((path) => path.playerId === invitee.id && !isReferralSlot(path.slot) && !path.unclaimed && !path.removed);
    if (claimed) await unlockReferral(snapshot, invitee, now);
  }
}

/** Avvisa chi ha ricevuto un percorso regalo. L'avviso è un di più: se non parte, il percorso c'è lo stesso. */
async function notifyGift(snapshot: Snapshot, userId: string | null) {
  if (!userId) return;
  const game = COMPETITIONS[snapshot.tournament.competition ?? "serie-a"];
  await sendPushToUsers([userId], {
    title: game.name,
    body: "Il tuo referral si è iscritto: hai un nuovo percorso disponibile.",
    english: { title: game.name, body: "The friend you invited has joined: you have a new free entry." },
    url: game.path,
  }).catch((error: unknown) => reportError("Avviso referral Survivor", error));
}

/** Il percorso comincia a giocare, e chi ha invitato il suo proprietario riceve il regalo. */
async function activatePath(snapshot: Snapshot, path: Snapshot["paths"][number], actorId: string | null, now: number) {
  const db = createAdminSupabase();
  must(await db.from("survivor_paths").update({ claimed_at: iso(now) }).eq("id", path.id).is("claimed_at", null));
  forgetShared(SHARED_TAGS.bonusGame); // Da adesso può giocare al gioco bonus.
  await logEvent(snapshot.tournament.id, "path.claimed", actorId, path.id);
  const owner = snapshot.players.find((player) => player.id === path.playerId);
  if (owner) await unlockReferral(snapshot, owner, now);
}

/** «Ho pagato»: il percorso comincia a giocare. L'admin controlla il pagamento e, se non c'è, lo toglie. */
export async function claimPayment(userId: string, tournamentId: string, pathId: string, now = Date.now()) {
  const snapshot = await loadSnapshot(tournamentId);
  const me = snapshot.players.find((player) => player.userId === userId);
  const path = snapshot.paths.find((item) => item.id === pathId && item.playerId === me?.id);
  if (!me || !path) throw fail("Questo percorso non è tuo.", 403);
  if (path.removed) throw fail("Questo percorso è stato escluso dal torneo.");
  if (!path.unclaimed) return;
  if (snapshot.tournament.status !== "open") throw fail("Il torneo non è in corso.");
  // Chi non ha confermato entro l'inizio resta fuori: niente ingressi dal turno dopo.
  if (!beforeStart(now, startsAt(snapshot))) throw fail("Il torneo è già iniziato: questo percorso non partecipa.");
  await activatePath(snapshot, path, userId, now);
}

/** «Rientra in gioco» + «Ho pagato»: stesse regole del rientro fatto dall'admin. */
export async function claimRebuy(userId: string, tournamentId: string, pathId: string, now = Date.now()) {
  const snapshot = await loadSnapshot(tournamentId);
  const me = snapshot.players.find((player) => player.userId === userId);
  if (!snapshot.paths.some((item) => item.id === pathId && item.playerId === me?.id)) throw fail("Questo percorso non è tuo.", 403);
  await addRebuy(userId, tournamentId, pathId, now);
}

export async function addSecondPath(userId: string, tournamentId: string, now = Date.now()) {
  const snapshot = await loadSnapshot(tournamentId);
  const me = snapshot.players.find((player) => player.userId === userId);
  if (!me) throw fail("Prima entra nella competizione.");
  if (snapshot.tournament.status !== "open" || !beforeStart(now, startsAt(snapshot))) throw fail("Il torneo è già iniziato: non si aggiungono percorsi.");
  const slot = nextPaidSlot(snapshot.paths.filter((path) => path.playerId === me.id).map((path) => path.slot));
  if (slot === null) throw fail("Hai già il massimo dei percorsi a pagamento.");
  await addPath(me.id, slot, now, snapshot.tournament.isTest);
  await logEvent(tournamentId, "path.added", userId);
}

async function writePick(snapshot: Snapshot, pathId: string, clubId: string, now: number) {
  const turn = currentTurn(snapshot);
  const path = snapshot.paths.find((item) => item.id === pathId);
  if (!path || !turn || snapshot.tournament.status !== "open") throw fail("In questo momento non si può scegliere.");
  const problem = choiceProblem(snapshot, path, turn, clubId, now);
  if (problem) throw fail(problem);
  const db = createAdminSupabase();
  const existing = snapshot.picks.find((pick) => pick.pathId === pathId && pick.turnId === turn.id);
  const { error } = await db.from("survivor_picks").upsert({
    id: existing?.id ?? randomUUID(),
    path_id: pathId,
    turn_id: turn.id,
    club_id: clubId,
    cycle: cycleFor(snapshot, pathId, turn.id),
    outcome: "pending",
    saved_at: iso(now),
  }, { onConflict: "path_id,turn_id" });
  if (error && /duplicate key/i.test(error.message)) throw fail("Hai già usato questa squadra in questo percorso.");
  must({ data: null, error });
}

export async function savePick(userId: string, tournamentId: string, pathId: string, clubId: string, now = Date.now()) {
  const snapshot = await loadSnapshot(tournamentId);
  const me = snapshot.players.find((player) => player.userId === userId);
  if (!snapshot.paths.some((path) => path.id === pathId && path.playerId === me?.id)) throw fail("Questo percorso non è tuo.", 403);
  if (snapshot.tournament.status === "draft") throw fail("Il torneo non è ancora aperto.");
  await writePick(snapshot, pathId, clubId, now);
}

/** La scelta inserita dall'admin: stesse regole del giocatore. */
export async function adminPick(actorId: string, tournamentId: string, pathId: string, clubId: string, now = Date.now()) {
  await writePick(await loadSnapshot(tournamentId), pathId, clubId, now);
  await logEvent(tournamentId, "pick.admin", actorId, pathId);
}

/** La fotografia con i risultati in diretta: solo per le schermate, mai per i verdetti. */
async function screenSnapshot(tournamentId: string, now: number, since: number) {
  const snapshot = await remembered(tournamentId, since, () => loadSnapshot(tournamentId));
  if (skyTurns(snapshot, now).length === 0) return snapshot;
  return withSkyScores(snapshot, await skyLiveScores(snapshot.tournament.competition), now);
}

/** Il proprio codice invito, creato la prima volta che va mostrato. */
async function readableCode(userId: string, current: string) {
  if (isReadableCode(current)) return current;
  const db = createAdminSupabase();
  const profile = must(await db.from("profiles").select("first_name, last_name, display_name").eq("id", userId).maybeSingle()) as { first_name?: string | null; last_name?: string | null; display_name: string | null } | null;
  const reserved = await reservedCodes();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const taken = must(await readAllRows<{ invite_code: string }>((from, to) => db.from("survivor_players").select("invite_code").order("id").range(from, to)));
    const code = nextCode({ firstName: profile?.first_name, lastName: profile?.last_name, username: profile?.display_name }, [...reserved, ...taken.map((row) => row.invite_code)]);
    const { error } = await db.from("survivor_players").update({ invite_code: code }).eq("invite_code", current);
    if (!error) return code;
    // Un omonimo ha preso lo stesso numero nello stesso istante: si riprova.
    if (!/duplicate key|23505/i.test(error.message)) must({ data: null, error });
  }
  throw fail("Non riesco a creare il codice invito. Riprova.");
}

/** Il torneo da mostrare ai giocatori: quello richiesto, o il vero più recente, o la prova. */
export async function playerScreen(userId: string, wanted: string | null, now = Date.now(), game: Competition = "serie-a", since = 0) {
  const [listed, archived] = await Promise.all([listTournamentRows(), readArchivedTournaments()]);
  const published = listed.filter((row) => row.status !== "draft" && !archived.includes(row.id));
  const tests = published.some((row) => row.is_test) && await seesTests(userId);
  const all = published.filter((row) => !row.is_test || tests);
  // Il torneo richiesto dice da sé il suo gioco.
  const asked = all.find((row) => row.id === wanted);
  const competition = asked ? competitionOf(asked.competition) : game;
  const rows = all.filter((row) => competitionOf(row.competition) === competition);
  const pick = rows.find((row) => row.id === wanted)
    ?? rows.find((row) => !row.is_test && row.status === "open")
    ?? rows.find((row) => row.status === "open")
    ?? rows[0];
  const snapshot = pick ? await screenSnapshot(pick.id, now, since) : null;
  const view = snapshot ? playerView(snapshot, userId, now) : null;
  // Se il codice non si crea il gioco si apre lo stesso, senza la scheda dell'invito.
  if (view?.inviteCode) {
    view.inviteCode = await readableCode(userId, view.inviteCode).catch(async (error: unknown) => {
      await reportError("Survivor: codice invito", error);
      return null;
    });
  }
  const [pay, ambassador] = await Promise.all([
    // Se le impostazioni non si leggono il pagamento non si mostra: il guasto si segnala, perché senza
    // queste istruzioni nessuno riesce a pagare.
    readGamePay(competition).catch(async (error: unknown) => {
      await reportError("Survivor: dati per il pagamento", error);
      return null;
    }),
    snapshot
      ? ambassadorScreen(snapshot, userId, now).catch(async (error: unknown) => {
        await reportError("Survivor: Ambassador", error);
        return null;
      })
      : null,
  ]);
  return {
    competition,
    pay,
    ambassador,
    tournaments: rows.map((row) => ({ id: row.id, name: row.name, isTest: row.is_test, finished: row.status === "finished" })),
    view,
  };
}

/** Bozze, archiviati e prove altrui per un giocatore non esistono. */
async function assertShown(userId: string, tournamentId: string) {
  const [rows, archived] = await Promise.all([listTournamentRows(), readArchivedTournaments()]);
  const row = rows.find((item) => item.id === tournamentId);
  if (!row || row.status === "draft" || archived.includes(row.id) || (row.is_test && !(await seesTests(userId)))) throw fail("Torneo non trovato.", 404);
}

/** Il tabellone di un turno già chiuso, per la consultazione e l'aggiornamento in diretta. */
export async function playerBoard(userId: string, tournamentId: string, turn: number | null, now = Date.now(), since = 0) {
  await assertShown(userId, tournamentId);
  return boardView(await screenSnapshot(tournamentId, now, since), userId, now, turn);
}

/** Il cammino di un percorso (le scelte dei turni chiusi), per chi tocca un nome in «Giornate». */
export async function playerPathHistory(userId: string, tournamentId: string, pathId: string, now = Date.now(), since = 0) {
  await assertShown(userId, tournamentId);
  const history = pathHistory(await screenSnapshot(tournamentId, now, since), pathId, now);
  if (!history) throw fail("Percorso non trovato.", 404);
  return history;
}

// ---------- Strumenti admin ----------

/** Prima dell'inizio, «Pagato» dell'admin vale anche come «Ho pagato»: al giocatore non si chiede più niente. */
export async function setPaid(actorId: string, tournamentId: string, pathId: string, paid: boolean, now = Date.now()) {
  const { snapshot, path } = await ownPath(tournamentId, pathId);
  const db = createAdminSupabase();
  must(await db.from("survivor_paths").update({ paid, paid_at: paid ? iso(Date.now()) : null }).eq("id", pathId));
  await logEvent(tournamentId, "path.paid", actorId, pathId, { paid });
  if (!paid || !path.unclaimed || path.removed || snapshot.tournament.status !== "open") return;
  // A torneo iniziato si registra solo il pagamento: il percorso non entra più.
  if (!beforeStart(now, startsAt(snapshot))) return;
  await activatePath(snapshot, path, actorId, now);
}

export async function setExcluded(actorId: string, tournamentId: string, pathId: string, excluded: boolean) {
  await ownPath(tournamentId, pathId);
  const db = createAdminSupabase();
  must(await db.from("survivor_paths").update({ excluded_at: excluded ? iso(Date.now()) : null }).eq("id", pathId));
  forgetShared(SHARED_TAGS.bonusGame);
  await logEvent(tournamentId, "path.excluded", actorId, pathId, { excluded });
}

async function ownPath(tournamentId: string, pathId: string) {
  const snapshot = await loadSnapshot(tournamentId);
  const path = snapshot.paths.find((item) => item.id === pathId);
  if (!path) throw fail("Percorso non trovato.", 404);
  return { snapshot, path };
}

export async function addRebuy(actorId: string, tournamentId: string, pathId: string, now = Date.now()) {
  const { snapshot, path } = await ownPath(tournamentId, pathId);
  const problem = rebuyCheck(snapshot, path, now);
  if (problem) throw fail(problem);
  const db = createAdminSupabase();
  must(await db.from("survivor_rebuys").insert({ id: randomUUID(), path_id: pathId, eliminated_turn: path.eliminatedTurn, paid: false, paid_at: null, created_at: iso(now), created_by: actorId }));
  must(await db.from("survivor_paths").update({ status: "alive", eliminated_turn: null }).eq("id", pathId));
  await logEvent(tournamentId, "path.rebuy", actorId, pathId, { turn: path.eliminatedTurn });
}

export async function setRebuyPaid(actorId: string, tournamentId: string, rebuyId: string, paid: boolean) {
  const snapshot = await loadSnapshot(tournamentId);
  const rebuy = snapshot.rebuys.find((item) => item.id === rebuyId);
  if (!rebuy) throw fail("Rientro non trovato.", 404);
  const db = createAdminSupabase();
  must(await db.from("survivor_rebuys").update({ paid, paid_at: paid ? iso(Date.now()) : null }).eq("id", rebuyId));
  await logEvent(tournamentId, "rebuy.paid", actorId, rebuy.pathId, { paid });
}

/** L'admin dà una vita in più: a pagamento, oppure da referral (gratis). */
export async function adminAddPath(actorId: string, tournamentId: string, playerId: string, referral: boolean, now = Date.now()) {
  const snapshot = await loadSnapshot(tournamentId);
  if (snapshot.tournament.status !== "open") throw fail("Il torneo non è in corso.");
  const player = snapshot.players.find((item) => item.id === playerId);
  if (!player) throw fail("Giocatore non trovato.", 404);
  const turn = currentTurn(snapshot);
  // Entrando a turno chiuso risulterebbe senza scelta, quindi subito eliminata.
  if (turn && turnClosed(turn, now)) throw fail("Le scelte di questo turno sono chiuse: aggiungi la vita dopo il calcolo.");
  const slots = snapshot.paths.filter((path) => path.playerId === playerId).map((path) => path.slot);
  const slot = referral ? nextReferralSlot(slots) : nextPaidSlot(slots);
  if (slot === null) throw fail(referral ? "Ha già le due vite da referral." : "Ha già tre percorsi a pagamento.");
  const added = await addPath(playerId, slot, now);
  await logEvent(tournamentId, "path.admin", actorId, null, { playerId, referral });
  if (referral && added) await notifyGift(snapshot, player.userId);
}

/** Sposta una vita tra «a pagamento» e «referral»: scelte e storia restano. */
export async function setReferral(actorId: string, tournamentId: string, pathId: string, referral: boolean, now = Date.now()) {
  const { snapshot, path } = await ownPath(tournamentId, pathId);
  const slots = snapshot.paths.filter((item) => item.playerId === path.playerId).map((item) => item.slot);
  const slot = referral
    ? (isReferralSlot(path.slot) ? null : nextReferralSlot(slots))
    : (isReferralSlot(path.slot) ? nextPaidSlot(slots) : null);
  if (slot === null) throw fail("Questa vita non si può spostare.");
  const db = createAdminSupabase();
  must(await db.from("survivor_paths").update({ slot, origin: referral ? "referral" : "paid", paid: referral, paid_at: referral ? iso(now) : null }).eq("id", pathId));
  await logEvent(tournamentId, "path.referral", actorId, pathId, { referral });
}

/** L'admin indica a mano grazie a quale iscritto è arrivato un percorso in regalo. */
export async function setBroughtBy(actorId: string, tournamentId: string, pathId: string, inviteeUserId: string, now = Date.now()) {
  const { snapshot, path } = await ownPath(tournamentId, pathId);
  if (!isReferralSlot(path.slot) || path.createdAt === undefined) throw fail("Questo percorso non è un referral.");
  if (inviteOf(path, snapshot.invites)) throw fail("Questo percorso ha già un nome: toglilo prima di cambiarlo.");
  const invitee = snapshot.players.find((player) => player.userId === inviteeUserId);
  if (!invitee || invitee.id === path.playerId) throw fail("Scegli un altro iscritto al torneo.");
  const known = snapshot.invites?.find((invite) => invite.inviteeUserId === inviteeUserId);
  if (known && known.inviterPlayerId !== path.playerId) throw fail(`${invitee.name} risulta già invitato da un altro giocatore.`);
  if (known && snapshot.paths.some((other) => inviteOf(other, snapshot.invites)?.id === known.id)) throw fail(`${invitee.name} ha già portato un altro percorso.`);
  const db = createAdminSupabase();
  const qualifiedAt = iso(path.createdAt);
  if (known) must(await db.from("survivor_invites").update({ qualified_at: qualifiedAt }).eq("id", known.id));
  else must(await db.from("survivor_invites").insert({ id: randomUUID(), tournament_id: tournamentId, inviter_player_id: path.playerId, invitee_user_id: inviteeUserId, registered_at: iso(now), qualified_at: qualifiedAt }));
  await logEvent(tournamentId, "referral.linked", actorId, pathId, { inviteeUserId });
}

/** Toglie un nome messo per sbaglio. Il percorso resta. */
export async function removeBroughtBy(actorId: string, tournamentId: string, pathId: string) {
  const { snapshot, path } = await ownPath(tournamentId, pathId);
  const invite = inviteOf(path, snapshot.invites);
  if (!invite) return;
  const db = createAdminSupabase();
  must(await db.from("survivor_invites").delete().eq("id", invite.id));
  await logEvent(tournamentId, "referral.removed", actorId, pathId, { inviteeUserId: invite.inviteeUserId });
}

// ---------- Solo tornei di prova ----------

async function testSnapshot(tournamentId: string) {
  const snapshot = await loadSnapshot(tournamentId);
  if (!snapshot.tournament.isTest) throw fail("Questo tasto vale solo nei tornei di prova.");
  return snapshot;
}

const FAKE_NAMES = ["Bomber", "Catenaccio", "Il Mago", "Fuorigioco", "Zona Cesarini", "Rabona", "Cucchiaio", "Tridente", "Mezzala", "Libero", "Trequartista", "Panchinaro"];

const MAX_FAKE = 300;

export async function addFakePlayers(tournamentId: string, count: number, now = Date.now()) {
  const snapshot = await testSnapshot(tournamentId);
  if (!beforeStart(now, startsAt(snapshot))) throw fail("A torneo iniziato non si aggiungono giocatori.");
  const taken = snapshot.players.filter((player) => player.userId === null).length;
  const players = Array.from({ length: Math.max(Math.min(taken + count, MAX_FAKE) - taken, 0) }, (_, offset) => {
    const index = taken + offset;
    const name = `${FAKE_NAMES[index % FAKE_NAMES.length]}${index >= FAKE_NAMES.length ? ` ${Math.floor(index / FAKE_NAMES.length) + 1}` : ""} (finto)`;
    return playerRow(tournamentId, null, name, now);
  });
  if (players.length === 0) return;
  const db = createAdminSupabase();
  // Tutti insieme: aggiungerne cinquanta uno alla volta richiederebbe troppo tempo.
  must(await db.from("survivor_players").insert(players));
  must(await db.from("survivor_paths").insert(players.map((player) => pathRow(player.id, 1, now))));
}

/** Un posto a caso, con i primi molto più probabili: così le scelte si concentrano come nella realtà. */
function favourite(length: number) {
  const weights = Array.from({ length }, (_, index) => 1 / (index + 1));
  let roll = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
  return Math.max(weights.findIndex((weight) => (roll -= weight) <= 0), 0);
}

/** Una squadra a caso per tutti i percorsi vivi che non hanno ancora scelto (anche i veri). */
export async function randomPicks(tournamentId: string, onlyFake: boolean, now = Date.now()) {
  const snapshot = await testSnapshot(tournamentId);
  const turn = currentTurn(snapshot);
  if (!turn || turnClosed(turn, now)) throw fail("Le scelte di questo turno sono chiuse.");
  const fake = new Set(snapshot.players.filter((player) => player.userId === null).map((player) => player.id));
  const done = new Set(snapshot.picks.filter((pick) => pick.turnId === turn.id).map((pick) => pick.pathId));
  const ranking = shuffled(snapshot.clubs);
  const rows = snapshot.paths.flatMap((path) => {
    if (path.status !== "alive" || path.excluded || done.has(path.id) || (onlyFake && !fake.has(path.playerId))) return [];
    const problem = choiceChecker(snapshot, path, turn, now);
    const free = ranking.filter((club) => problem(club.id) === null);
    if (free.length === 0) return [];
    return [{ id: randomUUID(), path_id: path.id, turn_id: turn.id, club_id: free[favourite(free.length)].id, cycle: cycleFor(snapshot, path.id, turn.id), outcome: "pending", saved_at: iso(now) }];
  });
  if (rows.length === 0) return;
  const db = createAdminSupabase();
  must(await db.from("survivor_picks").upsert(rows, { onConflict: "path_id,turn_id" }));
}

export async function closeTestTurn(tournamentId: string, now = Date.now()) {
  const snapshot = await testSnapshot(tournamentId);
  const turn = currentTurn(snapshot);
  if (!turn || turn.lockedAt !== null) throw fail("Non c'è un turno aperto da chiudere.");
  const db = createAdminSupabase();
  must(await db.from("survivor_turns").update({ locked_at: iso(now) }).eq("id", turn.id));
}

export type TestScore = "home" | "draw" | "away" | "held" | "clear";

const SCORES: Record<TestScore, { home_goals: number | null; away_goals: number | null; held: boolean }> = {
  home: { home_goals: 2, away_goals: 0, held: false },
  draw: { home_goals: 1, away_goals: 1, held: false },
  away: { home_goals: 0, away_goals: 2, held: false },
  held: { home_goals: null, away_goals: null, held: true },
  clear: { home_goals: null, away_goals: null, held: false },
};

export async function setTestScore(tournamentId: string, matchId: string, score: TestScore) {
  const snapshot = await testSnapshot(tournamentId);
  const turn = currentTurn(snapshot);
  if (!turn?.matches.some((match) => match.id === matchId)) throw fail("Si cambiano solo i risultati del turno in corso.");
  if (!SCORES[score]) throw fail("Risultato non valido.", 400);
  const db = createAdminSupabase();
  must(await db.from("survivor_test_matches").update(SCORES[score]).eq("id", matchId));
  await noteHeld(await loadSnapshot(tournamentId), Date.now());
}

export async function randomResults(tournamentId: string) {
  const snapshot = await testSnapshot(tournamentId);
  const turn = currentTurn(snapshot);
  if (!turn) throw fail("Non c'è un turno in corso.");
  const db = createAdminSupabase();
  for (const match of turn.matches) {
    if (match.finished || match.held) continue;
    const roll = Math.random();
    must(await db.from("survivor_test_matches").update(SCORES[roll < 0.45 ? "home" : roll < 0.7 ? "draw" : "away"]).eq("id", match.id));
  }
}

// ---------- Invito ----------

/** Ricorda chi ha invitato. Un invito che ha già «contato» non si cambia. */
async function recordInvite(tournamentId: string, inviterPlayerId: string, inviteeUserId: string, now: number) {
  const db = createAdminSupabase();
  const known = must(await db.from("survivor_invites").select("id, qualified_at").eq("tournament_id", tournamentId).eq("invitee_user_id", inviteeUserId).maybeSingle()) as { id: string; qualified_at: string | null } | null;
  if (known) {
    if (!known.qualified_at) must(await db.from("survivor_invites").update({ inviter_player_id: inviterPlayerId }).eq("id", known.id));
    return;
  }
  const { error } = await db.from("survivor_invites").insert({
    id: randomUUID(),
    tournament_id: tournamentId,
    inviter_player_id: inviterPlayerId,
    invitee_user_id: inviteeUserId,
    registered_at: iso(now),
    qualified_at: null,
  });
  if (error && !/duplicate key/i.test(error.message)) must({ data: null, error });
}
