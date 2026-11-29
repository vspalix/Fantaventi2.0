// Area superadmin, «Leghe»: stato delle leghe e interventi su una sola lega, con annullamento.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";
import {
  interventionList,
  leagueAdvice,
  leagueMatches,
  leagueStatus,
  teamPill,
  type DirectoryLeague,
  type LeagueWeek,
} from "../lib/admin-leagues";

const NOW = Date.parse("2026-11-29T10:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const from = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

const SEASON = "season-open";
const BOSS = "user-boss";
const STARTERS = ["GK1", "DEF1", "DEF2", "DEF3", "DEF4", "MID1", "MID2", "MID3", "FWD1", "FWD2", "FWD3"];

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
    lineups: [
      { id: "lineup-anna-2", fantasy_team_id: "team-anna", gameweek_id: "gw-2", origin: "user", saved_at: from(-3) },
      { id: "lineup-anna-1", fantasy_team_id: "team-anna", gameweek_id: "gw-1", origin: "user", saved_at: from(-201) },
    ],
    lineup_slots: [],
  };
  STARTERS.forEach((short, order) => {
    const id = `anna-${short}`;
    tables.players.push({ id, full_name: id });
    tables.player_registrations.push({ id: `reg-${id}`, player_id: id, season_id: SEASON, role: short.slice(0, -1), club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
    tables.lineup_slots.push({ lineup_id: "lineup-anna-1", player_id: id, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: order + 1 });
    tables.player_gameweek_stats.push({
      id: `stat-${id}`, gameweek_id: "gw-1", player_id: id, voto: 6,
      goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0, postponed: false,
    });
  });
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
    { joinCode: "CCC", delegateIds: [], memberTeamIds: [], memberUserIds: [] },
  );
  const marks = history.map((entry) => `${entry.id}:${entry.undone ? "annullato" : entry.undoable ? "annullabile" : "fisso"}`).join("|");
  check("Interventi: si annulla solo l'ultimo stato, gli annullamenti non fanno riga", marks === "2:annullabile|1:annullato|0:fisso", marks);

  // --- Con il finto database
  const fake = new FakeSupabase(seed());
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) delete process.env[name];

  try {
    const { loadLeagueDirectory, loadLeaguePage, loadLeagueWeekPoints, runLeagueAction, searchLeaguesByPeople } = await import("../lib/server/admin-leagues");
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
      "Nessuna formazione o giornata è stata riaperta o modificata",
      !fake.writes().some((call) => ["lineups", "lineup_slots", "gameweeks", "team_gameweek_scores"].includes(call.table)),
    );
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
