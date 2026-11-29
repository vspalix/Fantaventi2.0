// Area superadmin, «Leghe»: stato delle leghe e interventi su una sola lega (admin, squadre, codice,
// correzioni di punteggio, formazioni inserite), tutti con annullamento.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";
import {
  interventionList,
  leagueAdvice,
  correctionWeeks,
  leagueMatches,
  leagueStatus,
  lineupWeeks,
  teamPill,
  type DirectoryLeague,
  type LeagueWeek,
} from "../lib/admin-leagues";
import { adjustmentIssue, adjustmentOf, applyAdjustments, parsePointAdjustments } from "../lib/point-adjustments";

const NOW = Date.parse("2026-11-29T10:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const from = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

const SEASON = "season-open";
const BOSS = "user-boss";
const STARTERS = ["GK1", "DEF1", "DEF2", "DEF3", "DEF4", "MID1", "MID2", "MID3", "FWD1", "FWD2", "FWD3"];
const RESERVES = ["GK2", "DEF5", "DEF6", "MID4", "MID5", "MID6", "FWD4", "FWD5", "FWD6"];

function seed(): Tables {
  const league = (id: string, name: string, code: string, extra: Row = {}) => ({
    id, name, join_code: code, season_id: SEASON, owner_user_id: "user-anna", start_matchday: 1, end_matchday: 38,
    is_sandbox: false, settings: { defenseEnabled: false, captainEnabled: false }, competition_format: "classic", ...extra,
  });
  const team = (key: string, name: string) => ({ id: `team-${key}`, name, user_id: `user-${key}`, season_id: SEASON });
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 11, bonus_malus: {}, captain_modifier: [{ min_inclusive: 0, points: 0 }], double_captain_malus: false } }],
    seasons: [{ id: SEASON, code: "2026-27", status: "running", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    competitions: [{ id: "competition-1", code: "serie_a" }],
    competition_translations: [{ competition_id: "competition-1", locale: "it", name: "Serie A" }],
    gameweeks: [
      { id: "gw-1", season_id: SEASON, number: 1, status: "scored", deadline_at: from(-200) },
      { id: "gw-2", season_id: SEASON, number: 2, status: "open", deadline_at: from(5) },
    ],
    private_leagues: [
      league("league-bar", "Amici del Bar", "BAR12345"),
      league("league-uff", "Ufficio", "UFF12345"),
      league("league-lab", "Prova tecnica", "LAB12345", { is_sandbox: true }),
    ],
    fantasy_teams: [team("anna", "Longobarda"), team("bruno", "Atletico Divano"), team("carla", "Real Merenda"), team("dario", "Borussia"), team("elena", "Dinamo")],
    private_league_members: [
      ...["anna", "bruno", "carla"].map((key) => ({ private_league_id: "league-bar", fantasy_team_id: `team-${key}` })),
      { private_league_id: "league-uff", fantasy_team_id: "team-dario" },
    ],
    profiles: [
      { id: BOSS, display_name: "capo", email: "capo@example.test", platform_role: "super_admin" },
      ...["anna", "bruno", "carla", "dario", "elena"].map((key) => ({ id: `user-${key}`, display_name: key, email: `${key}@posta.test`, platform_role: "member" })),
    ],
    league_delegates: [],
    admin_audit_logs: [],
    players: [], player_registrations: [], roster_stints: [], player_gameweek_stats: [], real_matches: [], team_gameweek_scores: [],
    lineup_player_scores: [], season_clubs: [{ season_id: SEASON, club_id: "club-x" }], clubs: [{ id: "club-x", code: "XXX" }], club_translations: [],
    lineups: [
      { id: "lineup-anna-2", fantasy_team_id: "team-anna", gameweek_id: "gw-2", origin: "user", saved_at: from(-3) },
      { id: "lineup-anna-1", fantasy_team_id: "team-anna", gameweek_id: "gw-1", origin: "user", saved_at: from(-201) },
    ],
    lineup_slots: [],
  };
  // Rosa di venti per Anna e Bruno; Anna ha schierato i primi undici, tutti da 6.
  for (const key of ["anna", "bruno"]) {
    [...STARTERS, ...RESERVES].forEach((short, order) => {
      const id = `${key}-${short}`;
      tables.players.push({ id, full_name: id });
      tables.player_registrations.push({ id: `reg-${id}`, player_id: id, season_id: SEASON, role: short.slice(0, -1), club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
      tables.roster_stints.push({ id: `stint-${id}`, fantasy_team_id: `team-${key}`, player_id: id, active_from_gameweek: 1, active_until_gameweek: null });
      if (key === "anna" && order >= STARTERS.length) return;
      if (key === "anna") tables.lineup_slots.push({ lineup_id: "lineup-anna-1", player_id: id, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: order + 1 });
      tables.player_gameweek_stats.push({
        id: `stat-${id}`, gameweek_id: "gw-1", player_id: id, voto: 6,
        goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0, postponed: false,
      });
    });
  }
  return tables;
}

export async function runAdminLeagueChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  // --- Regole, senza database
  const week = (status: string, hours: number): LeagueWeek => ({ id: "w", number: 13, status, deadlineAt: new Date(NOW + hours * HOUR).toISOString() });
  const row = (over: Partial<DirectoryLeague> = {}): DirectoryLeague => ({
    id: "l", name: "Città Alta", joinCode: "ABC123", ownerName: "Marco", sandbox: false, teams: 10, filed: 7, from: 1, to: 38, ...over,
  });
  const states = [
    leagueStatus(row(), week("open", 100), NOW),
    leagueStatus(row(), week("open", 5), NOW),
    leagueStatus(row(), week("locked", -5), NOW),
    leagueStatus(row({ filed: 10 }), week("open", 5), NOW),
    leagueStatus(row({ teams: 0, filed: 0 }), week("open", 5), NOW),
    leagueStatus(row({ from: 20 }), week("open", 5), NOW),
    leagueStatus(row({ to: 10 }), week("open", 5), NOW),
    leagueStatus(row({ sandbox: true }), week("open", 5), NOW),
  ].map((status) => `${status.tone}:${status.label}`).join("|");
  check(
    "Elenco: le mancanti contano solo nell'ultimo giorno e a giornata chiusa",
    states === "ok:In regola|bad:3 senza formazione|warn:3 senza formazione|ok:In regola|warn:Nessuna squadra|muted:Parte dalla G20|muted:Conclusa|muted:Prova",
    states,
  );
  const advice = [
    leagueAdvice({ teams: 10, filed: 7, from: 1, to: 38, week: week("open", 100), now: NOW }),
    leagueAdvice({ teams: 10, filed: 7, from: 1, to: 38, week: week("open", 5), now: NOW }),
    leagueAdvice({ teams: 10, filed: 7, from: 1, to: 38, week: week("locked", -5), now: NOW }),
    leagueAdvice({ teams: 10, filed: 10, from: 1, to: 38, week: week("open", 5), now: NOW }),
  ].map((item) => `${item.tone}:${item.title}`).join("|");
  check("Scheda: il riquadro dice cosa non va", advice === "calm:Non devi fare niente|bad:3 squadre senza formazione|warn:3 squadre senza formazione|ok:Tutto in regola", advice);
  const pills = [
    teamPill({ origin: "office", savedAt: null }, week("locked", -5), NOW),
    teamPill({ origin: null, savedAt: null }, week("locked", -5), NOW),
    teamPill({ origin: null, savedAt: null }, week("open", 100), NOW),
    teamPill({ origin: null, savedAt: null }, null, NOW),
  ].map((pill) => pill.label).join("|");
  check("Squadre: d'ufficio, manca, da inviare", pills === "D'ufficio|Manca|Da inviare|—", pills);
  check(
    "Ricerca: nome senza accenti, codice e admin",
    leagueMatches(row(), "citta") && leagueMatches(row(), "abc1") && leagueMatches(row(), "marc") && !leagueMatches(row(), "zzz") && leagueMatches(row(), "  "),
  );
  const history = interventionList(
    [
      { id: "3", action: "league.undo", createdAt: "", adminName: "capo", detail: { of: "1" } },
      { id: "2", action: "league.code", createdAt: "", adminName: "capo", detail: { from: "BBB", to: "CCC" } },
      { id: "1", action: "league.code", createdAt: "", adminName: "capo", detail: { from: "AAA", to: "BBB" } },
      { id: "0", action: "league.rules", createdAt: "", adminName: "capo", detail: {} },
    ],
    { joinCode: "CCC", delegateIds: [], memberTeamIds: [], memberUserIds: [], adjustmentIds: [], lineups: {} },
  );
  const marks = history.map((entry) => `${entry.id}:${entry.undone ? "annullato" : entry.undoable ? "annullabile" : "fisso"}`).join("|");
  check("Interventi: si annulla solo l'ultimo stato, gli annullamenti non fanno riga", marks === "2:annullabile|1:annullato|0:fisso", marks);

  const weeks = [week("final", -400), week("scored", -200), week("locked", -5), week("open", -1), week("open", 30)].map((item, index) => ({ ...item, number: index + 1 }));
  const fill = lineupWeeks(weeks, NOW).map((item) => item.number).join();
  const fix = correctionWeeks(weeks).map((item) => item.number).join();
  check("Giornate: formazione dopo la chiusura e non definitiva, correzione solo se calcolata", fill === "4,3,2" && fix === "2,1", `${fill} / ${fix}`);
  const list = parsePointAdjustments([{ id: "a", teamId: "t", matchday: 1, points: 1.5, reason: "x" }, { id: "b", teamId: "t", matchday: 1, points: -0.5, reason: "y" }, { id: "c", teamId: "t", matchday: 2, points: 3, reason: "z" }, { id: "d", teamId: "t", matchday: 1, points: 0 }, null]);
  const summed = adjustmentOf(list, "t", 1);
  check("Correzioni: si sommano per squadra e giornata", list.length === 3 && summed.points === 1 && summed.reason === "x · y", JSON.stringify(summed));
  const counted = applyAdjustments(new Map([["t:w1", 66]]), list, [{ id: "w1", number: 1 }, { id: "w2", number: 2 }]);
  check("Correzioni: chi non ha punti resta senza", counted.get("t:w1") === 67 && counted.size === 1, JSON.stringify([...counted]));
  const issues = [adjustmentIssue(0, "motivo"), adjustmentIssue(0.3, "motivo"), adjustmentIssue(60, "motivo"), adjustmentIssue(1, " a "), adjustmentIssue(-1.5, "motivo")].map(Boolean).join();
  check("Correzioni: mezzo punto alla volta e motivo obbligatorio", issues === "true,true,true,true,false", issues);

  // --- Con il finto database
  const fake = new FakeSupabase(seed());
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) delete process.env[name];

  try {
    const { loadLeagueDirectory, loadLeaguePage, loadLeagueWeekPoints, loadLineupDraft, runLeagueAction, searchLeaguesByPeople } = await import("../lib/server/admin-leagues");
    const members = (leagueId: string) => fake.tables.private_league_members.filter((item) => item.private_league_id === leagueId).map((item) => String(item.fantasy_team_id)).sort().join();
    const delegates = () => fake.tables.league_delegates.map((item) => `${item.league_id}:${item.user_id}`).sort().join();
    const code = (leagueId: string) => String(fake.tables.private_leagues.find((item) => item.id === leagueId)?.join_code);
    const page = async () => (await loadLeaguePage("league-bar"))!;
    const refused = async (name: string, action: Promise<unknown>, wanted: RegExp) => {
      const message = await action.then(() => "accettato", (error: Error) => error.message);
      check(name, wanted.test(message), message);
    };

    const directory = await loadLeagueDirectory();
    const bar = directory.leagues.find((item) => item.id === "league-bar");
    check("Elenco: admin, codice, squadre e consegne", bar?.ownerName === "anna" && bar.joinCode === "BAR12345" && bar.teams === 3 && bar.filed === 1, JSON.stringify(bar));

    const byTeam = await searchLeaguesByPeople("merenda");
    const byPerson = await searchLeaguesByPeople("dario@posta");
    check("Ricerca: per nome squadra", Object.keys(byTeam).join() === "league-bar" && byTeam["league-bar"][0] === "squadra Real Merenda", JSON.stringify(byTeam));
    check("Ricerca: per email della persona", Object.keys(byPerson).join() === "league-uff" && byPerson["league-uff"][0] === "partecipa dario", JSON.stringify(byPerson));

    const first = await page();
    check("Scheda: prima chi non ha consegnato", first.teams.map((item) => item.name).join("|") === "Atletico Divano|Real Merenda|Longobarda", first.teams.map((item) => item.name).join("|"));
    check("Scheda: giornata corrente e giornate della lega", first.week?.number === 2 && first.weeks.length === 2 && first.interventions.length === 0);
    check("Scheda: lega inesistente", (await loadLeaguePage("league-niente")) === null);

    // Undici 6 più l'imbattibilità del portiere, accesa di partenza nella lega.
    const points = await loadLeagueWeekPoints("league-bar", "gw-1");
    const annaPoints = points.scores.find((score) => score.fantasyTeamId === "team-anna")?.total;
    check("Punteggi: quelli calcolati con le regole della lega", annaPoints === 67, JSON.stringify(points.scores));

    await runLeagueAction(BOSS, "league-bar", { type: "grant", userId: "user-bruno" });
    const granted = await page();
    check("Admin: nominato solo in questa lega", delegates() === "league-bar:user-bruno" && granted.delegates[0]?.name === "bruno", delegates());
    check("Admin: l'intervento resta scritto e si può annullare", granted.interventions[0]?.label === "bruno: nomina ad admin" && granted.interventions[0].undoable === true, JSON.stringify(granted.interventions));
    await refused("Admin: non due volte", runLeagueAction(BOSS, "league-bar", { type: "grant", userId: "user-bruno" }), /già admin/);
    await refused("Admin: solo chi partecipa", runLeagueAction(BOSS, "league-bar", { type: "grant", userId: "user-dario" }), /partecipante/);
    await refused("Squadra: chi ha creato la lega non si toglie", runLeagueAction(BOSS, "league-bar", { type: "expel", fantasyTeamId: "team-anna" }), /non si può togliere/);
    await refused("Squadra: solo di questa lega", runLeagueAction(BOSS, "league-bar", { type: "expel", fantasyTeamId: "team-dario" }), /non è nella lega/);

    await runLeagueAction(BOSS, "league-bar", { type: "expel", fantasyTeamId: "team-bruno" });
    check(
      "Squadra tolta: via dalla lega e dagli admin, le altre leghe intatte",
      members("league-bar") === "team-anna,team-carla" && delegates() === "" && members("league-uff") === "team-dario",
      `${members("league-bar")} / ${delegates()}`,
    );
    check("Squadra tolta: rosa e squadra restano", fake.tables.fantasy_teams.length === 5 && fake.tables.lineups.length === 2);
    const expelled = (await page()).interventions.find((entry) => entry.action === "league.expel")!;
    await runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: expelled.id });
    check("Annulla: la squadra torna, anche come admin", members("league-bar") === "team-anna,team-bruno,team-carla" && delegates() === "league-bar:user-bruno", `${members("league-bar")} / ${delegates()}`);
    const after = (await page()).interventions.find((entry) => entry.id === expelled.id);
    check("Annulla: resta segnato", after?.undone === true && after.undoable === false);
    await refused("Annulla: non due volte", runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: expelled.id }), /già stato annullato/);
    await refused("Annulla: solo interventi di questa lega", runLeagueAction(BOSS, "league-uff", { type: "undo", entryId: expelled.id }), /non trovato/);

    await runLeagueAction(BOSS, "league-bar", { type: "revoke", userId: "user-bruno" });
    check("Admin: revocato", delegates() === "");
    const revoked = (await page()).interventions.find((entry) => entry.action === "league.admin_revoke")!;
    await runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: revoked.id });
    check("Annulla: la revoca torna indietro", delegates() === "league-bar:user-bruno", delegates());

    await runLeagueAction(BOSS, "league-bar", { type: "code" });
    const second = code("league-bar");
    check("Codice: cambia solo in questa lega", second !== "BAR12345" && code("league-uff") === "UFF12345", second);
    const firstChange = (await page()).interventions.find((entry) => entry.action === "league.code")!;
    await new Promise((done) => setTimeout(done, 5));
    await runLeagueAction(BOSS, "league-bar", { type: "code" });
    await refused("Codice: il cambio vecchio non si annulla", runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: firstChange.id }), /cose sono cambiate/);
    const lastChange = (await page()).interventions.find((entry) => entry.action === "league.code" && entry.undoable)!;
    await runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: lastChange.id });
    check("Codice: annullando torna quello di prima", code("league-bar") === second, code("league-bar"));

    // Chi è tolto e rientra con un'altra squadra non si raddoppia.
    await runLeagueAction(BOSS, "league-bar", { type: "expel", fantasyTeamId: "team-carla" });
    fake.tables.fantasy_teams.push({ id: "team-carla-2", name: "Carla bis", user_id: "user-carla", season_id: SEASON });
    fake.tables.private_league_members.push({ private_league_id: "league-bar", fantasy_team_id: "team-carla-2" });
    const gone = (await page()).interventions.find((entry) => entry.action === "league.expel" && !entry.undone)!;
    check("Squadra rientrata: «Annulla» sparisce", gone.undoable === false);
    await refused("Squadra rientrata: non si rimette la vecchia", runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: gone.id }), /cose sono cambiate/);

    await refused("Lega di prova: non si tocca da qui", runLeagueAction(BOSS, "league-lab", { type: "code" }), /Collaudo/);
    await refused("Intervento sconosciuto", runLeagueAction(BOSS, "league-bar", { type: "sblocca" } as never), /non riconosciuto/);
    check(
      "Admin, squadre e codice non toccano formazioni, giornate o punteggi",
      !fake.writes().some((call) => ["lineups", "lineup_slots", "gameweeks", "team_gameweek_scores"].includes(call.table)),
    );

    // --- Correzione del punteggio
    const marked: string[] = [];
    fake.rpc.mark_league_standings_stale = (args) => {
      marked.push(...((args as { p_league_ids: string[] }).p_league_ids));
      return null;
    };
    /** Quante volte la lega è stata segnata «da ricalcolare» da quando si è guardato l'ultima volta. */
    const marks = () => {
      const found = marked.splice(0);
      return found.every((id) => id === "league-bar") ? found.length : -1;
    };
    const { loadScoreAudit, loadCompactSheets } = await import("../lib/server/score-audit");
    const { updateLeague } = await import("../lib/server/leagues");
    const totalOf = async (teamId: string) => (await loadLeagueWeekPoints("league-bar", "gw-1")).scores.find((score) => score.fantasyTeamId === teamId);
    const settings = () => fake.tables.private_leagues.find((item) => item.id === "league-bar")!.settings as Record<string, unknown>;
    const give = (teamId: string, gameweekId: string, value: number, reason = "Assist non conteggiato") => (
      runLeagueAction(BOSS, "league-bar", { type: "points", fantasyTeamId: teamId, gameweekId, points: value, reason })
    );
    await refused("Correzione: solo giornate calcolate", give("team-anna", "gw-2", 1), /già calcolata/);
    await refused("Correzione: solo squadre di questa lega", give("team-dario", "gw-1", 1), /non è nella lega/);
    await refused("Correzione: serve il motivo", give("team-anna", "gw-1", 1, ""), /motivo/);
    await refused("Correzione: serve un punteggio da correggere", give("team-carla-2", "gw-1", 1), /non ha un punteggio/);
    await give("team-anna", "gw-1", 1.5);
    check("Classifiche salvate: la correzione segna solo questa lega da ricalcolare", marks() === 1);
    const fixed = await totalOf("team-anna");
    check("Correzione: classifica e punteggi della lega la contano", fixed?.total === 68.5 && fixed.correction === 1.5, JSON.stringify(fixed));
    check("Correzione: le altre impostazioni restano come erano", settings().defenseEnabled === false && settings().captainEnabled === false && Object.keys(settings()).sort().join() === "captainEnabled,defenseEnabled,pointAdjustments", Object.keys(settings()).join());
    const audit = await loadScoreAudit(BOSS, "league-bar", "gw-1", "team-anna", "member");
    check("Correzione: nel dettaglio squadra, con il motivo", audit.sum.total === 68.5 && audit.sum.correction === 1.5 && audit.sum.correctionNote === "Assist non conteggiato", JSON.stringify(audit.sum));
    const sheet = (await loadCompactSheets(BOSS, "league-bar", "gw-1")).find((item) => item.fantasyTeamId === "team-anna");
    check("Correzione: anche nelle schede compatte", sheet?.total === 68.5 && sheet.bonuses.correction === 1.5, JSON.stringify(sheet?.bonuses));
    await updateLeague(BOSS, "league-bar", { rules: { visibility: "public", pointAdjustments: [] } });
    check("Correzione: salvare le regole non la cancella", (await totalOf("team-anna"))?.total === 68.5);
    await updateLeague(BOSS, "league-bar", { rules: { pointAdjustments: [{ id: "falsa", teamId: "team-anna", matchday: 1, points: 40, reason: "falsa" }] } });
    check("Correzione: non si scrive dalle impostazioni di lega", (await totalOf("team-anna"))?.total === 68.5);
    const correction = (await page()).interventions.find((entry) => entry.action === "league.points")!;
    check("Correzione: nello storico, annullabile", correction.label === "Longobarda: +1,5 punti, G1 · Assist non conteggiato" && correction.undoable, correction.label);
    await runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: correction.id });
    check("Annulla: il punteggio torna quello calcolato", (await totalOf("team-anna"))?.total === 67);
    marks();

    // --- Formazione inserita dall'admin
    const lineupOf = (teamId: string, gameweekId: string) => fake.tables.lineups.find((item) => item.fantasy_team_id === teamId && item.gameweek_id === gameweekId);
    const slotsOf = (teamId: string, gameweekId: string) => fake.tables.lineup_slots.filter((item) => item.lineup_id === lineupOf(teamId, gameweekId)?.id);
    const stored = (teamId: string, gameweekId: string) => fake.tables.team_gameweek_scores.find((item) => item.fantasy_team_id === teamId && item.gameweek_id === gameweekId);
    const file = (teamId: string, gameweekId: string, draft: { pick: { playerIds: string[]; benchIds: string[]; captainId: string | null; viceId: string | null } }) => (
      runLeagueAction(BOSS, "league-bar", { type: "lineup", fantasyTeamId: teamId, gameweekId, ...draft.pick })
    );
    await refused("Formazione: a giornata aperta la salva il giocatore", loadLineupDraft("league-bar", "team-bruno", "gw-2"), /ancora aperta/);
    await refused("Formazione: solo squadre di questa lega", loadLineupDraft("league-bar", "team-dario", "gw-1"), /non è nella lega/);
    const draft = await loadLineupDraft("league-bar", "team-bruno", "gw-1");
    check("Formazione: senza precedenti parte da una proposta completa", draft.source === "auto" && draft.pick.playerIds.length === 11 && draft.pick.benchIds.length === 9, JSON.stringify([draft.source, draft.pick.playerIds.length, draft.pick.benchIds.length]));
    await refused("Formazione: stesse regole del giocatore", file("team-bruno", "gw-1", { pick: { ...draft.pick, playerIds: draft.pick.playerIds.slice(1), benchIds: [...draft.pick.benchIds, draft.pick.playerIds[0]] } }), /11 titolari|capitano/);
    await file("team-bruno", "gw-1", draft);
    check("Classifiche salvate: anche una formazione inserita", marks() === 1);
    check("Formazione: salvata come consegnata, venti calciatori", lineupOf("team-bruno", "gw-1")?.origin === "user" && slotsOf("team-bruno", "gw-1").length === 20, String(slotsOf("team-bruno", "gw-1").length));
    check("Formazione: a giornata calcolata il punteggio salvato si rifà, solo per quella squadra", Boolean(stored("team-bruno", "gw-1")) && fake.tables.team_gameweek_scores.length === 1, String(fake.tables.team_gameweek_scores.length));
    check("Formazione: conta in classifica", ((await totalOf("team-bruno"))?.total ?? 0) > 0);
    const entered = (await page()).interventions.find((entry) => entry.action === "league.lineup")!;
    check("Formazione: nello storico, annullabile", entered.label === "Formazione inserita: Atletico Divano, G1" && entered.undoable, entered.label);

    // La giornata dopo, chiusa ma non calcolata: si parte da quella precedente.
    fake.tables.gameweeks.find((item) => item.id === "gw-2")!.deadline_at = from(-1);
    const next = await loadLineupDraft("league-bar", "team-bruno", "gw-2");
    check("Formazione: parte da quella della giornata prima", next.source === "previous" && next.sourceMatchday === 1 && next.pick.captainId === draft.pick.captainId, JSON.stringify([next.source, next.sourceMatchday]));
    await file("team-bruno", "gw-2", next);
    check("Formazione: a giornata non calcolata niente punteggi salvati", Boolean(lineupOf("team-bruno", "gw-2")) && !stored("team-bruno", "gw-2"));

    await runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: entered.id });
    check("Classifiche salvate: anche annullandola", marks() >= 1);
    check("Annulla: senza formazione torna quella d'ufficio, come se non avesse consegnato", lineupOf("team-bruno", "gw-1")?.origin === "office", String(lineupOf("team-bruno", "gw-1")?.origin));

    // Sostituire una formazione esistente e tornare indietro.
    const mine = await loadLineupDraft("league-bar", "team-anna", "gw-1");
    check("Formazione: parte da quella già salvata", mine.source === "saved" && mine.pick.playerIds.length === 11 && mine.pick.benchIds.length === 9, mine.source);
    await file("team-anna", "gw-1", mine);
    check("Formazione: sostituita senza doppioni", fake.tables.lineups.filter((item) => item.fantasy_team_id === "team-anna" && item.gameweek_id === "gw-1").length === 1 && slotsOf("team-anna", "gw-1").length === 20);
    const replaced = (await page()).interventions.find((entry) => entry.action === "league.lineup" && entry.detail.fantasyTeamId === "team-anna")!;
    // Cambiata dopo da qualcun altro: non si annulla più.
    const captainSlot = slotsOf("team-anna", "gw-1").find((slot) => slot.is_captain)!;
    captainSlot.is_captain = false;
    await refused("Annulla: non se la formazione è cambiata dopo", runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: replaced.id }), /cose sono cambiate/);
    captainSlot.is_captain = true;
    await runLeagueAction(BOSS, "league-bar", { type: "undo", entryId: replaced.id });
    check("Annulla: torna la formazione di prima", slotsOf("team-anna", "gw-1").length === 11 && !slotsOf("team-anna", "gw-1").some((slot) => slot.is_captain), String(slotsOf("team-anna", "gw-1").length));

    fake.tables.gameweeks.find((item) => item.id === "gw-1")!.status = "final";
    await refused("Formazione: a giornata definitiva non si tocca", file("team-anna", "gw-1", mine), /definitiva/);
    await give("team-anna", "gw-1", -1);
    check("Correzione: vale anche sulle giornate definitive", (await totalOf("team-anna"))?.total === 66);
    check("Le altre leghe non sono state toccate", code("league-uff") === "UFF12345" && members("league-uff") === "team-dario" && !fake.tables.team_gameweek_scores.some((item) => item.fantasy_team_id === "team-dario"));
    check("Nessuna giornata è stata riaperta", !fake.writes().some((call) => call.table === "gameweeks"));
  } catch (error) {
    check("Prova completata", false, error instanceof Error ? error.message : String(error));
  } finally {
    await fake.stop();
  }

  return { passed: total - failures.length, total, failures };
}

runAdminLeagueChecks().then((result) => {
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
});
