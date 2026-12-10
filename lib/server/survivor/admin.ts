// Cosa vede il pannello admin di FantaSurvivor e i suoi comandi.
import { getCurrentSeason } from "@/lib/server/catalog";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { adminView } from "@/lib/survivor/views";
import * as service from "./service";
import { fail, listTournamentRows, loadSnapshot, must } from "./store";

export async function adminList(now = Date.now()) {
  const db = createAdminSupabase();
  const season = await getCurrentSeason(db);
  const [rows, weeks] = await Promise.all([
    listTournamentRows(),
    db.from("gameweeks").select("number, deadline_at").eq("season_id", season.id).order("number"),
  ]);
  return {
    tournaments: rows.map((row) => ({ id: row.id, name: row.name, status: row.status, isTest: row.is_test, startMatchday: row.start_matchday })),
    /** Le giornate da cui un torneo può ancora partire. */
    matchdays: (must(weeks) as { number: number; deadline_at: string }[])
      .filter((week) => new Date(week.deadline_at).getTime() > now)
      .map((week) => week.number),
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
  count?: number;
  onlyFake?: boolean;
};

/** Esegue un comando e restituisce il torneo su cui lavorare. */
export async function runAdminAction(actorId: string, input: AdminAction) {
  const id = input.id ?? "";
  const pathId = input.pathId ?? "";
  if (input.action === "create" || input.action === "createTest") {
    const season = await getCurrentSeason(createAdminSupabase());
    const isTest = input.action === "createTest";
    const created = await service.createTournament(actorId, {
      name: input.name || (isTest ? "Torneo di prova" : ""),
      isTest,
      seasonId: season.id,
      startMatchday: input.startMatchday ?? null,
    });
    if (isTest) await service.addFakePlayers(created, 6);
    return created;
  }
  if (input.action === "update") await service.updateTournament(actorId, id, { name: input.name, prizeText: input.prizeText, startMatchday: input.startMatchday });
  else if (input.action === "open") await service.openTournament(actorId, id);
  else if (input.action === "delete") {
    await service.deleteTournament(id);
    return null;
  } else if (input.action === "paid") await service.setPaid(actorId, id, pathId, input.paid === true);
  else if (input.action === "rebuyPaid") await service.setRebuyPaid(actorId, id, input.rebuyId ?? "", input.paid === true);
  else if (input.action === "exclude") await service.setExcluded(actorId, id, pathId, input.excluded === true);
  else if (input.action === "rebuy") await service.addRebuy(actorId, id, pathId);
  else if (input.action === "addLife") await service.adminAddPath(actorId, id, input.playerId ?? "", input.referral === true);
  else if (input.action === "setReferral") await service.setReferral(actorId, id, pathId, input.referral === true);
  else if (input.action === "linkReferral") await service.setBroughtBy(actorId, id, pathId, input.inviteeUserId ?? "");
  else if (input.action === "unlinkReferral") await service.removeBroughtBy(actorId, id, pathId);
  else if (input.action === "pick") await service.adminPick(actorId, id, pathId, input.clubId ?? "");
  else if (input.action === "advance") await service.advance(id);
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
