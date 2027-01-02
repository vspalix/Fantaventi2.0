// Cosa vede il pannello admin di Survivor e di Last Man Standing, e i suoi comandi.
import { getCurrentSeason } from "@/lib/server/catalog";
import { reportError } from "@/lib/server/error-report";
import { editPremierMatch, premierRows, syncPremier, syncPremierIfDue } from "@/lib/server/premier";
import { readArchivedTournaments } from "@/lib/server/platform-settings";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { competitionOf, premierSeason, type Competition } from "@/lib/survivor/competition";
import { adminView } from "@/lib/survivor/views";
import { sendEntryList } from "./entry-list";
import { noteHeldMatchesSafely } from "./jobs";
import * as service from "./service";
import { fail, listTournamentRows, loadSnapshot, must } from "./store";

/** Le giornate da cui un torneo può ancora partire. */
async function startableMatchdays(competition: Competition, now: number) {
  if (competition === "premier") {
    try {
      await syncPremierIfDue(now);
      const first = new Map<number, number>();
      for (const row of await premierRows(premierSeason(now))) {
        first.set(row.matchday, Math.min(first.get(row.matchday) ?? Infinity, Date.parse(row.kickoff_at)));
      }
      return [...first].filter(([, kickoff]) => kickoff > now).map(([number]) => number).sort((a, b) => a - b);
    } catch (error) {
      // Il pannello si apre lo stesso: la tendina resta vuota.
      await reportError("Last Man Standing: calendario e risultati", error);
      return [];
    }
  }
  const db = createAdminSupabase();
  const season = await getCurrentSeason(db);
  const weeks = await db.from("gameweeks").select("number, deadline_at").eq("season_id", season.id).order("number");
  return (must(weeks) as { number: number; deadline_at: string }[])
    .filter((week) => new Date(week.deadline_at).getTime() > now)
    .map((week) => week.number);
}

export async function adminList(competition: Competition = "serie-a", now = Date.now()) {
  const [rows, matchdays, archived] = await Promise.all([listTournamentRows(competition), startableMatchdays(competition, now), readArchivedTournaments()]);
  return {
    competition,
    tournaments: rows.map((row) => ({ id: row.id, name: row.name, status: row.status, isTest: row.is_test, startMatchday: row.start_matchday, archived: archived.includes(row.id) })),
    matchdays,
  };
}

export async function adminDetail(id: string) {
  return adminView(await loadSnapshot(id), Date.now());
}

export type AdminAction = {
  action?: string;
  id?: string;
  name?: string;
  prizeText?: string;
  startMatchday?: number | null;
  pathId?: string;
  playerId?: string;
  referral?: boolean;
  inviteeUserId?: string;
  clubId?: string;
  rebuyId?: string;
  matchId?: string;
  score?: service.TestScore;
  paid?: boolean;
  excluded?: boolean;
  archived?: boolean;
  count?: number;
  onlyFake?: boolean;
  competition?: string;
  held?: boolean;
  goals?: [number, number];
  auto?: boolean;
};

/** Esegue un comando e restituisce il torneo su cui lavorare. */
export async function runAdminAction(actorId: string, input: AdminAction) {
  const id = input.id ?? "";
  const pathId = input.pathId ?? "";
  if (input.action === "create" || input.action === "createTest") {
    const season = await getCurrentSeason(createAdminSupabase());
    const isTest = input.action === "createTest";
    const competition = competitionOf(input.competition);
    // I tornei di prova si distinguono dal numero: «Torneo di prova 1», «2», «3»…
    const testName = isTest && !input.name ? `Torneo di prova ${await nextTestNumber(competition)}` : "";
    const created = await service.createTournament(actorId, {
      name: input.name || testName,
      isTest,
      seasonId: season.id,
      startMatchday: input.startMatchday ?? null,
      competition,
    });
    if (isTest) await service.addFakePlayers(created, 6);
    return created;
  }
  if (input.action === "update") await service.updateTournament(actorId, id, { name: input.name, prizeText: input.prizeText, startMatchday: input.startMatchday });
  else if (input.action === "open") await service.openTournament(actorId, id);
  else if (input.action === "delete") {
    await service.deleteTournament(id);
    return null;
  } else if (input.action === "archive") await service.archiveTournament(actorId, id, input.archived !== false);
  else if (input.action === "paid") await service.setPaid(actorId, id, pathId, input.paid === true);
  else if (input.action === "rebuyPaid") await service.setRebuyPaid(actorId, id, input.rebuyId ?? "", input.paid === true);
  else if (input.action === "exclude") await service.setExcluded(actorId, id, pathId, input.excluded === true);
  else if (input.action === "rebuy") await service.addRebuy(actorId, id, pathId);
  else if (input.action === "addLife") await service.adminAddPath(actorId, id, input.playerId ?? "", input.referral === true);
  else if (input.action === "setReferral") await service.setReferral(actorId, id, pathId, input.referral === true);
  else if (input.action === "linkReferral") await service.setBroughtBy(actorId, id, pathId, input.inviteeUserId ?? "");
  else if (input.action === "unlinkReferral") await service.removeBroughtBy(actorId, id, pathId);
  else if (input.action === "pick") await service.adminPick(actorId, id, pathId, input.clubId ?? "");
  else if (input.action === "advance") {
    // In Last Man Standing «Aggiorna adesso» rilegge subito Sky.
    const { tournament } = await loadSnapshot(id);
    if (tournament.competition === "premier" && !tournament.isTest) await syncPremier();
    await service.advance(id);
  } else if (input.action === "premierMatch") {
    const snapshot = await loadSnapshot(id);
    const matchId = input.matchId ?? "";
    if (snapshot.tournament.competition !== "premier" || !snapshot.turns.some((turn) => turn.matches.some((match) => match.id === matchId))) {
      throw fail("Partita non trovata.", 404);
    }
    await editPremierMatch(matchId, { held: input.held, goals: input.goals, auto: input.auto });
    await noteHeldMatchesSafely();
  }
  else if (input.action === "telegramList") await sendEntryList(id);
  else if (input.action === "reopen") await service.reopenLastTurn(actorId, id);
  else if (input.action === "declare") await service.declareAliveWinners(actorId, id);
  else if (input.action === "fakePlayers") await service.addFakePlayers(id, Math.min(Math.max(input.count ?? 1, 1), 50));
  else if (input.action === "randomPicks") await service.randomPicks(id, input.onlyFake === true);
  else if (input.action === "closeTurn") await service.closeTestTurn(id);
  else if (input.action === "score") await service.setTestScore(id, input.matchId ?? "", input.score as service.TestScore);
  else if (input.action === "randomResults") await service.randomResults(id);
  else throw fail("Azione non prevista.", 400);
  return id;
}

/** Il numero dopo il più alto già usato dai tornei di prova di questo campionato. */
async function nextTestNumber(competition: Competition) {
  const rows = await listTournamentRows(competition);
  const used = rows.filter((row) => row.is_test).map((row) => Number(/(\d+)\s*$/.exec(row.name)?.[1] ?? 0));
  return Math.max(0, ...used) + 1;
}
