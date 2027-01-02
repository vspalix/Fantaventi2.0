// Gioco bonus: scrive solo nelle sue due tabelle. Partite e risultati li legge dai calendari che ci sono già.
import { choicesFor, closingOf, isMarket, isOpen, onlyMembers, outcomeOf, OU_LINES, standingOf, takesPart, tallyOf, tallyVisible, viewFor, type Membership, type PronosticoItem, type PronosticoView } from "@/lib/pronostico";
import { writeAdminAudit } from "@/lib/server/audit";
import { getCurrentSeason } from "@/lib/server/catalog";
import { PROVISIONAL_SOURCE, readScores } from "@/lib/server/provisional-votes";
import { readAllChunks, readAllRows } from "@/lib/server/read-all";
import { forgetShared, shared, SHARED_TAGS } from "@/lib/server/shared-cache";
import { heldRow, listTournamentRows, loadClubs } from "@/lib/server/survivor/store";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { COMPETITIONS, competitionOf, premierSeason, type Competition } from "@/lib/survivor/competition";

const DB_NOT_READY = "Il database del pronostico non è ancora pronto.";

function fail(message: string, status = 409) {
  return Object.assign(new Error(message), { status });
}

/** Le tabelle si creano a mano: finché mancano, il giochino semplicemente non compare. */
function missingTables(message: string) {
  return /pronostic/i.test(message) && /could not find|schema cache|does not exist/i.test(message);
}

function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (!result.error) return result.data;
  if (missingTables(result.error.message)) throw fail(DB_NOT_READY);
  throw new Error(result.error.message);
}

type Row = { id: string; competition: string; edition: number; match_id: string; home: string; away: string; market: string; line: number | string | null; created_at: string };
type AnswerRow = { pronostico_id: string; user_id: string; choice: string };
type MatchRow = { id: string; kickoff_at: string; status: string; home_goals: number | null; away_goals: number | null; held: boolean };

const COLUMNS = "id, competition, edition, match_id, home, away, market, line, created_at";

/**
 * Le partite di quei pronostici, con orario e risultato di adesso.
 * Il gioco dove si pubblica non dice il campionato: in Survivor si può proporre anche una partita di Premier.
 */
async function loadMatches(ids: string[]): Promise<Map<string, MatchRow>> {
  if (ids.length === 0) return new Map();
  const [serieA, premier] = await Promise.all([loadSerieA(ids), loadPremier(ids)]);
  return new Map([...serieA, ...premier].map((row) => [row.id, row]));
}

async function loadPremier(ids: string[]): Promise<MatchRow[]> {
  const db = createAdminSupabase();
  const rows = must(await readAllChunks<MatchRow & { admin_held: boolean | null }>(ids, (chunk, from, to) => db
    .from("premier_matches").select("id, kickoff_at, status, home_goals, away_goals, held, admin_held").in("id", chunk).order("id").range(from, to)));
  return rows.map((row) => ({ ...row, held: row.admin_held ?? row.held }));
}

async function loadSerieA(ids: string[]): Promise<MatchRow[]> {
  const db = createAdminSupabase();
  type Real = Omit<MatchRow, "held"> & { gameweek_id: string; postponed: boolean | null; hold_status: string | null };
  const rows = must(await readAllChunks<Real>(ids, (chunk, from, to) => db
    .from("real_matches").select("id, gameweek_id, kickoff_at, status, home_goals, away_goals, postponed, hold_status").in("id", chunk).order("id").range(from, to)));
  // La giornata si conferma giorni dopo, ma il punteggio di fine partita c'è già la sera stessa:
  // è quello salvato con le letture dei voti, solo per le partite che la fonte dà finite.
  const waiting = [...new Set(rows.filter((row) => row.status !== "finished").map((row) => row.gameweek_id))];
  const readings = waiting.length === 0
    ? []
    : must(await db.from("vote_imports").select("source_note").in("gameweek_id", waiting).eq("source", PROVISIONAL_SOURCE)) as { source_note: string }[];
  const scores = new Map(readings.flatMap((row) => Object.entries(readScores(row.source_note))));
  return rows.map((row) => {
    const early = row.status === "finished" ? undefined : scores.get(row.id);
    const score = early ? { status: "finished", home_goals: early[0], away_goals: early[1] } : {};
    return { ...row, ...score, held: heldRow(row) };
  });
}

/** Il torneo che dà diritto al gioco bonus: quello aperto o, se non c'è, l'ultimo finito. Bozze e prove non contano. */
async function bonusTournament(competition: Competition) {
  const rows = (await listTournamentRows(competition)).filter((row) => !row.is_test && row.status !== "draft");
  return rows.find((row) => row.status === "open") ?? rows[0] ?? null;
}

type MemberRow = { user_id: string | null; survivor_paths: Membership[] };

/** Chi partecipa a quel torneo; con `userId` si guarda solo quella persona. */
async function membersOf(competition: Competition, userId?: string): Promise<Set<string>> {
  const tournament = await bonusTournament(competition);
  if (!tournament) return new Set();
  const db = createAdminSupabase();
  const rows = must(await readAllRows<MemberRow>((from, to) => {
    const query = db.from("survivor_players").select("user_id, survivor_paths(claimed_at, excluded_at)").eq("tournament_id", tournament.id);
    return (userId ? query.eq("user_id", userId) : query).order("id").range(from, to);
  }));
  return new Set(rows.flatMap((row) => (row.user_id && takesPart(row.survivor_paths) ? [row.user_id] : [])));
}

/** Le chiusure dei turni del torneo aperto di quel gioco, l'ultimo creato. Vuoto se non ce n'è uno. */
async function turnDeadlines(competition: Competition): Promise<number[]> {
  const db = createAdminSupabase();
  const open = (await listTournamentRows(competition)).find((row) => row.status === "open" && !row.is_test);
  if (!open) return [];
  const turns = must(await db.from("survivor_turns").select("deadline_at").eq("tournament_id", open.id)) as { deadline_at: string }[];
  return turns.map((turn) => Date.parse(turn.deadline_at));
}

function itemOf(row: Row, match: MatchRow | undefined, deadlines: readonly number[]): PronosticoItem {
  const market = isMarket(row.market) ? row.market : "1x2";
  const line = row.line === null ? null : Number(row.line);
  const scored = match?.status === "finished" && match.home_goals !== null && match.away_goals !== null;
  return {
    id: row.id,
    competition: competitionOf(row.competition),
    edition: row.edition,
    home: row.home,
    away: row.away,
    market,
    line,
    closesAt: match ? closingOf(Date.parse(match.kickoff_at), Date.parse(row.created_at), deadlines) : 0,
    outcome: scored ? outcomeOf(market, line, match.home_goals!, match.away_goals!) : null,
    // Una partita sparita dal calendario non elimina nessuno.
    voided: !match || match.held,
  };
}

/** Le risposte di ciascuno, a quei pronostici. */
async function answersByUser(ids: string[]) {
  const db = createAdminSupabase();
  const rows = must(await readAllChunks<AnswerRow>(ids, (chunk, from, to) => db
    .from("pronostico_risposte").select("pronostico_id, user_id, choice").in("pronostico_id", chunk).order("pronostico_id").order("user_id").range(from, to)));
  const people = new Map<string, Map<string, string>>();
  for (const row of rows) people.set(row.user_id, (people.get(row.user_id) ?? new Map()).set(row.pronostico_id, row.choice));
  return people;
}

/** Quanti sono ancora vivi e come si è diviso l'ultimo pronostico: uguale per tutti, quindi non si conta a ogni visita. */
const crowd = shared(SHARED_TAGS.bonusGame, 60, async (competition: Competition) => {
  const db = createAdminSupabase();
  const rows = must(await db.from("pronostici").select(COLUMNS).eq("competition", competition).order("created_at").order("id")) as Row[];
  const current = rows.filter((row) => row.edition === rows.at(-1)?.edition);
  const [matches, answers, deadlines, members] = await Promise.all([
    loadMatches(current.map((row) => row.match_id)),
    answersByUser(current.map((row) => row.id)),
    turnDeadlines(competition),
    membersOf(competition),
  ]);
  const people = onlyMembers(answers, members);
  const last = current.at(-1)?.id ?? "";
  const { alive, players } = standingOf(current.map((row) => itemOf(row, matches.get(row.match_id), deadlines)), people.values(), Date.now());
  return {
    alive,
    players,
    last,
    counts: tallyOf(last, people.values()),
  };
});

/** Quello che va a schermo: il proprio gioco bonus, quanti sono ancora vivi su quanti hanno giocato e, a risposte chiuse, chi ha detto cosa. */
export type PronosticoScreen = PronosticoView & { /** Partecipa al torneo: senza, il gioco bonus si vede ma non si gioca. */ member: boolean; alive: number; players: number; counts: Record<string, number> | null };

/** Il gioco bonus di chi guarda, per Survivor o per Last Man. Null se non c'è niente da mostrare. */
export async function pronosticoFor(userId: string, competition: Competition, now = Date.now()): Promise<PronosticoScreen | null> {
  const db = createAdminSupabase();
  const closing = turnDeadlines(competition);
  const membership = membersOf(competition, userId);
  // Gli errori si leggono sotto, dove si aspetta.
  closing.catch(() => undefined);
  membership.catch(() => undefined);
  const [listed, answered] = await Promise.all([
    db.from("pronostici").select(COLUMNS).eq("competition", competition).order("created_at").order("id"),
    db.from("pronostico_risposte").select("pronostico_id, user_id, choice").eq("user_id", userId),
  ]);
  if (listed.error && missingTables(listed.error.message)) return null;
  const rows = must(listed) as Row[];
  const answers = must(answered) as AnswerRow[];
  if (rows.length === 0) return null;
  const [matches, others, deadlines, members] = await Promise.all([loadMatches(rows.map((row) => row.match_id)), crowd(competition), closing, membership]);
  const view = viewFor(
    rows.map((row) => itemOf(row, matches.get(row.match_id), deadlines)),
    new Map(answers.map((answer) => [answer.pronostico_id, answer.choice])),
    now,
  );
  if (!view) return null;
  const counts = others.last === view.id && tallyVisible(view, now) ? others.counts : null;
  return { ...view, member: members.has(userId), alive: others.alive, players: others.players, counts };
}

export async function saveAnswer(userId: string, id: string, choice: string, now = Date.now()) {
  const db = createAdminSupabase();
  const row = must(await db.from("pronostici").select(COLUMNS).eq("id", id).maybeSingle()) as Row | null;
  if (!row) throw fail("Questo pronostico non c'è più.", 404);
  const view = await pronosticoFor(userId, competitionOf(row.competition), now);
  if (view && !view.member) throw fail(`Il gioco bonus è per chi partecipa a ${COMPETITIONS[view.competition].name}: iscriviti e premi «Ho pagato».`, 403);
  if (view?.late) throw fail("Il gioco bonus è già iniziato: entri dal prossimo.");
  if (view?.eliminated) throw fail("Sei stato eliminato dal gioco bonus.");
  if (!view || view.id !== id) throw fail("C'è un pronostico più nuovo: ricarica la pagina.");
  if (!view.open) throw fail("Il tempo per rispondere è finito.");
  if (!choicesFor(view.market, view.line).some((option) => option.id === choice)) throw fail("Scelta non prevista.", 400);
  must(await db.from("pronostico_risposte").upsert(
    { pronostico_id: id, user_id: userId, choice, saved_at: new Date(now).toISOString() },
    { onConflict: "pronostico_id,user_id" },
  ));
  forgetShared(SHARED_TAGS.bonusGame);
  return view.competition;
}

export type UpcomingMatch = { id: string; home: string; away: string; kickoffAt: number; league: string };

/** C'è un gioco bonus che aspetta l'orario o il risultato di una partita di Premier: il calendario va tenuto aggiornato. */
export async function bonusWaitsForPremier(): Promise<boolean> {
  const db = createAdminSupabase();
  const listed = await db.from("pronostici").select("match_id").order("created_at", { ascending: false }).limit(20);
  if (listed.error && missingTables(listed.error.message)) return false;
  const ids = (must(listed) as { match_id: string }[]).map((row) => row.match_id);
  if (ids.length === 0) return false;
  return (must(await db.from("premier_matches").select("id").in("id", ids).eq("status", "scheduled").limit(1)) as unknown[]).length > 0;
}

/** Le prossime partite di un campionato, tra cui l'admin sceglie. */
async function upcomingMatches(competition: Competition, now: number): Promise<UpcomingMatch[]> {
  const db = createAdminSupabase();
  const after = new Date(now).toISOString();
  let rows: { id: string; home_club_id: string; away_club_id: string; kickoff_at: string }[];
  let seasonId = "";
  if (competition === "premier") {
    rows = must(await db.from("premier_matches").select("id, home_club_id, away_club_id, kickoff_at, held, admin_held")
      .eq("season", premierSeason(now)).eq("status", "scheduled").gt("kickoff_at", after).order("kickoff_at").limit(40)) as typeof rows;
    rows = (rows as (typeof rows[number] & { held: boolean; admin_held: boolean | null })[]).filter((row) => !(row.admin_held ?? row.held));
  } else {
    seasonId = (await getCurrentSeason(db)).id;
    const weeks = must(await db.from("gameweeks").select("id").eq("season_id", seasonId)) as { id: string }[];
    const found = must(await db.from("real_matches").select("id, home_club_id, away_club_id, kickoff_at, postponed, hold_status")
      .in("gameweek_id", weeks.map((week) => week.id)).gt("kickoff_at", after).order("kickoff_at").limit(40)) as (typeof rows[number] & { postponed: boolean | null; hold_status: string | null })[];
    rows = found.filter((row) => !heldRow(row));
  }
  const clubs = new Map((await loadClubs(seasonId, competition)).map((club) => [club.id, club.name]));
  return rows.map((row) => ({
    id: row.id,
    home: clubs.get(row.home_club_id) ?? "Casa",
    away: clubs.get(row.away_club_id) ?? "Trasferta",
    kickoffAt: Date.parse(row.kickoff_at),
    league: COMPETITIONS[competition].league,
  }));
}

export type AdminPronostico = PronosticoItem & { current: boolean; answers: Record<string, number> };
/** Come sta il gioco bonus in corso di un campionato. */
export type BonusStatus = { edition: number; players: number; alive: number };
export type AdminPronostici = {
  ready: boolean;
  items: AdminPronostico[];
  matches: Record<Competition, UpcomingMatch[]>;
  status: Record<Competition, BonusStatus | null>;
};

export async function adminPronostici(now = Date.now()): Promise<AdminPronostici> {
  const db = createAdminSupabase();
  const listed = await readAllRows<Row>((from, to) => db.from("pronostici").select(COLUMNS).order("created_at").order("id").range(from, to));
  if (listed.error && missingTables(listed.error.message)) {
    return { ready: false, items: [], matches: { "serie-a": [], premier: [] }, status: { "serie-a": null, premier: null } };
  }
  const rows = must(listed);
  const [answers, matches, nextSerieA, nextPremier, serieADeadlines, premierDeadlines, serieAMembers, premierMembers] = await Promise.all([
    readAllRows<AnswerRow>((from, to) => db
      .from("pronostico_risposte").select("pronostico_id, user_id, choice").order("pronostico_id").order("user_id").range(from, to)).then(must),
    loadMatches([...new Set(rows.map((row) => row.match_id))]),
    upcomingMatches("serie-a", now),
    upcomingMatches("premier", now),
    turnDeadlines("serie-a"),
    turnDeadlines("premier"),
    membersOf("serie-a"),
    membersOf("premier"),
  ]);
  const members = { "serie-a": serieAMembers, premier: premierMembers };
  const deadlines = { "serie-a": serieADeadlines, premier: premierDeadlines };
  const items = rows.map((row) => itemOf(row, matches.get(row.match_id), deadlines[competitionOf(row.competition)]));

  const byUser = new Map<string, Map<string, string>>();
  for (const answer of answers) byUser.set(answer.user_id, (byUser.get(answer.user_id) ?? new Map()).set(answer.pronostico_id, answer.choice));
  const status = (competition: Competition): BonusStatus | null => {
    const own = items.filter((item) => item.competition === competition);
    return own.length === 0 ? null : standingOf(own, onlyMembers(byUser, members[competition]).values(), now);
  };

  return {
    ready: true,
    // Ogni gioco può proporre le partite dei due campionati: il suo viene per primo.
    matches: { "serie-a": [...nextSerieA, ...nextPremier], premier: [...nextPremier, ...nextSerieA] },
    status: { "serie-a": status("serie-a"), premier: status("premier") },
    items: items.map((item) => {
      const counted: Record<string, number> = {};
      for (const answer of answers) if (answer.pronostico_id === item.id && members[item.competition].has(answer.user_id)) counted[answer.choice] = (counted[answer.choice] ?? 0) + 1;
      return { ...item, current: items.findLast((other) => other.competition === item.competition) === item, answers: counted };
    }).reverse().slice(0, 20),
  };
}

export type PronosticoAction =
  | { action: "create"; competition?: string; matchId?: string; market?: string; line?: number; restart?: boolean }
  | { action: "delete"; id?: string };

export async function runPronosticoAction(adminId: string, body: PronosticoAction, now = Date.now()) {
  const db = createAdminSupabase();
  if (body.action === "create") {
    const competition = competitionOf(body.competition);
    const match = (await Promise.all([upcomingMatches("serie-a", now), upcomingMatches("premier", now)])).flat().find((item) => item.id === body.matchId);
    if (!match) throw fail("Scegli una partita che deve ancora iniziare.", 400);
    if (!isMarket(body.market)) throw fail("Scegli il tipo di pronostico.", 400);
    const line = body.market === "ou" ? Number(body.line) : null;
    if (line !== null && !(OU_LINES as readonly number[]).includes(line)) throw fail("Scegli la soglia dell'Over/Under.", 400);
    const last = must(await db.from("pronostici").select(COLUMNS).eq("competition", competition)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle()) as Row | null;
    const restart = body.restart === true;
    // Chi non risponde esce: un pronostico ancora aperto non si può coprire con quello dopo.
    if (last && !restart) {
      const [matches, deadlines] = await Promise.all([loadMatches([last.match_id]), turnDeadlines(competition)]);
      if (isOpen(itemOf(last, matches.get(last.match_id), deadlines), now)) {
        throw fail("Al pronostico precedente si può ancora rispondere: aspetta la chiusura, oppure annullalo.");
      }
    }
    const edition = last ? last.edition + (restart ? 1 : 0) : 1;
    const created = must(await db.from("pronostici")
      .insert({ competition, edition, match_id: match.id, home: match.home, away: match.away, market: body.market, line })
      .select("id").single()) as { id: string };
    forgetShared(SHARED_TAGS.bonusGame);
    await writeAdminAudit(adminId, { action: "pronostico.create", targetType: "pronostico", targetId: created.id, detail: { competition, edition, home: match.home, away: match.away, market: body.market, line } });
    return;
  }
  if (body.action === "delete") {
    const row = must(await db.from("pronostici").delete().eq("id", String(body.id ?? "")).select("home, away").maybeSingle()) as { home: string; away: string } | null;
    forgetShared(SHARED_TAGS.bonusGame);
    if (row) await writeAdminAudit(adminId, { action: "pronostico.delete", targetType: "pronostico", targetId: String(body.id), detail: row });
    return;
  }
  throw fail("Azione non prevista.", 400);
}
