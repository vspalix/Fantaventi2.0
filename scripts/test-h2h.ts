// Scontri diretti: il calendario fa incontrare tutte le squadre, e chi entra, esce o cancella
// l'account non cambia le sfide già giocate. Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Row, type Tables } from "./fake-supabase";
import {
  freezeCalendar,
  AVERAGE_RIVAL,
  matchdayPairing,
  newH2hCalendar,
  parseH2hCalendar,
  roundRobin,
  ROUND_ROBIN_FROM,
} from "../lib/h2h";
import { seedTeams } from "../lib/cup";
import { averageRival, DEFAULT_GOAL_BANDS, headToHeadPoints, parseLeagueRules } from "../lib/league-rules";
import { buildOfficialRegulation } from "../lib/rules/official-regulation";

const SEASON = "00000091-0000-4000-8000-000000000000";
const LEAGUE = "00000002-0000-4000-8000-000000000000";
const STARTERS = ["GK1", "DEF1", "DEF2", "DEF3", "DEF4", "MID1", "MID2", "MID3", "FWD1", "FWD2", "FWD3"];
/** Il voto di tutti gli undici nelle giornate 1 e 2. */
const VOTES: Record<string, number[]> = { A: [7.5, 6], B: [6, 7.5], C: [6.5, 5], D: [5, 7] };
const teamId = (team: string) => `team-${team}`;
const userId = (team: string) => `user-${team}`;

function seed(): Tables {
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 11, bonus_malus: {}, captain_modifier: [{ min_inclusive: 0, points: 0 }], double_captain_malus: false } }],
    seasons: [{ id: SEASON, code: "2026-27", status: "running", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    competitions: [{ id: "competition-1", code: "serie_a" }],
    competition_translations: [{ competition_id: "competition-1", locale: "it", name: "Serie A" }],
    gameweeks: [1, 2, 3, 4].map((number) => ({
      id: `gw-${number}`, season_id: SEASON, number,
      status: number < 3 ? "final" : number === 3 ? "open" : "scheduled",
      deadline_at: number < 3 ? `2026-09-0${number}T14:00:00.000Z` : `2099-09-0${number}T14:00:00.000Z`,
    })),
    private_leagues: [{
      id: LEAGUE, name: "Scontri", season_id: SEASON, owner_user_id: userId("A"), join_code: "SCONTRI2",
      settings: { format: "h2h", defenseEnabled: false, captainEnabled: false, cleanSheetEnabled: false, h2h: { since: 1, frozen: [], gone: {} } },
      competition_format: "h2h", start_matchday: 1, end_matchday: 4, is_sandbox: false,
    }],
    private_league_members: Object.keys(VOTES).map((team) => ({ private_league_id: LEAGUE, fantasy_team_id: teamId(team) })),
    fantasy_teams: Object.keys(VOTES).map((team) => ({ id: teamId(team), season_id: SEASON, user_id: userId(team), name: `Squadra ${team}`, is_sandbox: false })),
    profiles: [...Object.keys(VOTES), "E"].map((team) => ({ id: userId(team), display_name: `utente_${team}`, platform_role: "member" })),
    players: [], player_registrations: [], roster_stints: [], lineups: [], lineup_slots: [], player_gameweek_stats: [],
    real_matches: [], team_gameweek_scores: [], lineup_player_scores: [], vote_imports: [], league_delegates: [],
    league_regulations: [], league_feed: [], league_badges: [], live_rank_snapshots: [], checkpoint_moves: [], roster_checkpoint_uses: [],
    user_notices: [], push_subscriptions: [], device_push_tokens: [], admin_audit_logs: [],
  };
  for (const [team, votes] of Object.entries(VOTES)) {
    for (const short of STARTERS) {
      const id = `${team}-${short}`;
      tables.players.push({ id, full_name: id });
      tables.player_registrations.push({ id: `reg-${id}`, player_id: id, season_id: SEASON, role: short.slice(0, -1), club_id: "club-x", effective_from_gameweek: 1, effective_to_gameweek: null });
      tables.roster_stints.push({ id: `stint-${id}`, fantasy_team_id: teamId(team), player_id: id, active_from_gameweek: 1, active_until_gameweek: null });
    }
    votes.forEach((vote, index) => {
      const gameweek = `gw-${index + 1}`;
      const lineup = `lineup-${team}-${index + 1}`;
      tables.lineups.push({ id: lineup, fantasy_team_id: teamId(team), gameweek_id: gameweek, origin: "user", status: "locked" } as Row);
      STARTERS.forEach((short, order) => {
        tables.lineup_slots.push({ lineup_id: lineup, player_id: `${team}-${short}`, is_captain: false, is_vice_captain: false, is_starter: true, slot_order: order + 1 });
        tables.player_gameweek_stats.push({
          id: `stat-${team}-${short}-${gameweek}`, gameweek_id: gameweek, player_id: `${team}-${short}`, voto: vote,
          goals: 0, assists: 0, yellow_cards: 0, red_cards: 0, penalties_scored: 0, penalties_missed: 0, penalties_saved: 0, own_goals: 0, goals_conceded: 0, postponed: false,
        });
      });
    });
  }
  return tables;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

type Check = (name: string, ok: boolean, detail?: string) => void;

const ODD = "00000003-0000-4000-8000-000000000000";

/** Una lega dispari già giocata, la classifica a parità di punti e il via dell'admin. */
async function runStartChecks(fake: FakeSupabase, check: Check) {
  const { computeLeagueSnapshot } = await import("../lib/server/saved-standings");
  const leagues = await import("../lib/server/leagues");
  const { championshipState, reopenChampionship, startChampionship } = await import("../lib/server/league-start");
  const { loadH2hFixtures } = await import("../lib/server/h2h-fixtures");
  const { loadLiveCenter } = await import("../lib/server/live-center");
  const { loadInvitePreview } = await import("../lib/server/invite-preview");
  const { createAdminSupabase } = await import("../lib/supabase/admin");
  const rows = async (leagueId: string) => (await computeLeagueSnapshot(createAdminSupabase(), leagueId))!.rows;
  const refusal = async (action: () => Promise<unknown>) => {
    try {
      await action();
      return "";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const restore = structuredClone(fake.tables);
  const settingsOf = (leagueId: string) => fake.tables.private_leagues.find((row) => row.id === leagueId)!.settings as { h2h: { needsStart: boolean; since: number; started: { matchday: number; teams: string[] } | null }; visibility?: string };

  // --- Tre squadre, due giornate giocate
  const base = fake.tables.private_leagues[0];
  fake.tables.private_leagues.push({ ...structuredClone(base), id: ODD, name: "Dispari", join_code: "DISPARI2" });
  fake.tables.private_league_members.push(...["A", "B", "C"].map((team) => ({ private_league_id: ODD, fantasy_team_id: teamId(team) })));
  const odd = await loadH2hFixtures(userId("A"), ODD, 1);
  const resting = odd.alone[0];
  const mean = odd.matches.flatMap((match) => [match.home.points, match.away.points]).reduce<number>((sum, value) => sum + Number(value), 0) / 2;
  check("Giornata giocata in tre: chi è senza avversario ha la media delle altre due", odd.alone.length === 1 && resting.versusAverage && resting.average === Math.round(mean * 100) / 100 && resting.others.length === 2, JSON.stringify(odd.alone));
  const mineWeeks = (await Promise.all(["A", "B", "C"].map(async (team) => (await loadH2hFixtures(userId(team), ODD, 1)).mine))).flat();
  check("Nel calendario personale compare la media con il suo punteggio", mineWeeks.some((week) => week.opponent === AVERAGE_RIVAL && week.number <= 2 && week.opponentPoints !== null), JSON.stringify(mineWeeks));

  // --- A parità di punti passa chi ha più fantapunti, non il nome
  const name = fake.tables.fantasy_teams.find((row) => row.id === teamId("A"))!;
  name.name = "Zeta";
  const ranked = await rows(LEAGUE);
  const ordered = ranked.every((row, index) => index === 0 || ranked[index - 1].points > row.points || (ranked[index - 1].points === row.points && Number(ranked[index - 1].fantasy) >= Number(row.fantasy)));
  const zeta = ranked.findIndex((row) => row.teamName === "Zeta");
  const delta = ranked.findIndex((row) => row.teamName === "Squadra D");
  check("A parità di punti passa davanti chi ha più fantapunti", ordered && ranked[zeta].points === ranked[delta].points && Number(ranked[zeta].fantasy) > Number(ranked[delta].fantasy) && zeta < delta && ranked[zeta].rank < ranked[delta].rank, JSON.stringify(ranked.map((row) => [row.teamName, row.points, row.fantasy, row.rank])));

  // --- Lega nuova: aspetta il via
  const created = await leagues.createLeague(userId("A"), "a@prova.test", "Nuova", { format: "h2h", defenseEnabled: false, captainEnabled: false, cleanSheetEnabled: false }, { startMatchday: 3, endMatchday: 4 });
  const id = created.id;
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  fake.tables.private_leagues.find((row) => row.id === id)!.is_sandbox ??= false;
  check("Una lega 1 contro 1 appena creata aspetta il via", settingsOf(id).h2h.needsStart === true);
  check("Con una squadra sola non si avvia", (await refusal(() => startChampionship(userId("A"), id))).includes("almeno due"));
  for (const team of ["B", "C"]) await leagues.joinLeague(userId(team), `${team}@prova.test`, created.joinCode);
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  const waiting = await championshipState(userId("A"), id);
  check("Prima del via: tre squadre, si partirebbe dalla giornata 3", waiting.pending && waiting.teams === 3 && waiting.nextMatchday === 3 && waiting.startedAt === null, JSON.stringify(waiting));
  const empty = await rows(id);
  const quiet = await loadH2hFixtures(userId("A"), id, 3);
  const live = await loadLiveCenter(await leagues.getLeagueDetail(userId("A"), id), userId("A"));
  check("Prima del via niente punti, sfide o diretta", empty.every((row) => row.points === 0) && quiet.pending && quiet.matches.length === 0 && quiet.mine.length === 0 && live.phase === "none");
  check("Solo l'admin di lega avvia", (await refusal(() => startChampionship(userId("B"), id))).includes("Solo l'admin"));

  // --- Il via
  await startChampionship(userId("A"), id);
  const after = await championshipState(userId("A"), id);
  check("Dopo il via il calendario è fissato", !after.pending && after.startedAt === 3 && after.teams === 3 && after.canReopen && settingsOf(id).h2h.started?.teams.length === 3, JSON.stringify(after));
  const opening = await loadH2hFixtures(userId("A"), id, 3);
  check("Dalla giornata 3 ci sono le sfide", !opening.pending && opening.matches.length === 1 && opening.alone.length === 1 && opening.mine.map((week) => week.number).join() === "3,4", JSON.stringify(opening.mine));
  check("Non si avvia due volte", (await refusal(() => startChampionship(userId("A"), id))).includes("già avviato"));
  check("Dopo il via non si entra con il codice", (await refusal(() => leagues.joinLeague(userId("E"), "e@prova.test", created.joinCode))).includes("già iniziato"));
  settingsOf(id).visibility = "public";
  check("Dopo il via non si entra nemmeno da lega pubblica, e non compare nell'elenco", (await refusal(() => leagues.joinPublicLeague(userId("E"), "e@prova.test", id))).includes("già iniziato")
    && !(await leagues.listPublicLeagues(userId("E"))).leagues.some((league) => league.id === id)
    && (await refusal(() => leagues.ensureLeagueTeam(userId("E"), id))).includes("già iniziato")
    && !fake.tables.private_league_members.some((row) => row.private_league_id === id && row.fantasy_team_id === teamId("E")));
  check("L'invito dice che il campionato è iniziato", (await loadInvitePreview(created.joinCode))?.closed === true);
  check("Dopo il via formato e giornata di inizio non cambiano", (await refusal(() => leagues.updateLeague(userId("A"), id, { startMatchday: 4 }))).includes("avviato")
    && (await refusal(() => leagues.updateLeague(userId("A"), id, { rules: { format: "classic", ranking: "sum", phases: [] } }))).includes("avviato"));
  await leagues.updateLeague(userId("A"), id, { name: "Nuovissima", rules: { visibility: "private" } });
  check("Le altre impostazioni si salvano e il calendario resta", settingsOf(id).h2h.started?.matchday === 3);

  // --- Ripensamento prima della prima giornata
  await reopenChampionship(userId("A"), id);
  check("Riaprendo le iscrizioni torna in attesa", settingsOf(id).h2h.needsStart === true && settingsOf(id).h2h.started === null);
  await leagues.joinLeague(userId("E"), "e@prova.test", created.joinCode);
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  await startChampionship(userId("A"), id);
  check("Al nuovo via ci sono quattro squadre", settingsOf(id).h2h.started?.teams.length === 4);
  const third = fake.tables.gameweeks.find((week) => week.id === "gw-3")!;
  Object.assign(third, { status: "locked", deadline_at: "2026-09-03T14:00:00.000Z" });
  check("A campionato cominciato non si torna indietro", (await refusal(() => reopenChampionship(userId("A"), id))).includes("non si riaprono") && !(await championshipState(userId("A"), id)).canReopen);
  const fixed = await loadH2hFixtures(userId("A"), id, 4);
  const quitter = fake.tables.private_league_members.find((row) => row.private_league_id === id && row.fantasy_team_id !== created.teamId)!.fantasy_team_id as string;
  await leagues.removeParticipant(userId("A"), id, quitter);
  const thinner = await loadH2hFixtures(userId("A"), id, 4);
  check("Se una squadra esce il calendario non si rimescola", thinner.matches.length === 1 && thinner.alone.length === 1 && fixed.matches.some((match) => match.home.id === thinner.matches[0].home.id && match.away.id === thinner.matches[0].away.id), JSON.stringify(thinner.matches));
  Object.assign(third, { status: "open", deadline_at: "2099-09-03T14:00:00.000Z" });

  // --- «A fasi» con la regular season 1 contro 1: il via sposta la regular season, la coppa resta in fondo
  const phased = await leagues.createLeague(userId("B"), "b@prova.test", "Fasi", {
    format: "hybrid", cup: { qualifiers: 2, length: "one" },
    phases: [{ kind: "regular", format: "h2h", fromMatchday: 3, toMatchday: 3 }, { kind: "knockout", format: "h2h", fromMatchday: 4, toMatchday: 4 }],
  }, { startMatchday: 3, endMatchday: 4 });
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  const row = fake.tables.private_leagues.find((item) => item.id === phased.id)!;
  row.is_sandbox ??= false;
  check("Una lega a fasi con scontri aspetta il via", settingsOf(phased.id).h2h.needsStart === true);
  // L'admin si è fatto aspettare: sulla carta la coppa sarebbe già cominciata.
  row.start_matchday = 1;
  (row.settings as { phases: unknown }).phases = [{ kind: "regular", format: "h2h", fromMatchday: 1, toMatchday: 1 }, { kind: "knockout", format: "h2h", fromMatchday: 2, toMatchday: 4 }];
  check("Prima del via si entra anche se le date della coppa sono passate", (await refusal(() => leagues.joinLeague(userId("C"), "c@prova.test", phased.joinCode))) === "");
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  await startChampionship(userId("B"), phased.id);
  const phases = (row.settings as { phases: { kind: string; fromMatchday: number; toMatchday: number }[] }).phases;
  check("Al via la regular season parte da lì e la coppa viene dopo", Number(row.start_matchday) === 3
    && JSON.stringify(phases.map((phase) => [phase.kind, phase.fromMatchday, phase.toMatchday])) === JSON.stringify([["regular", 3, 3], ["knockout", 4, 4]]), JSON.stringify([row.start_matchday, phases]));
  check("Dal via nella lega a fasi non si entra", (await refusal(() => leagues.joinLeague(userId("E"), "e@prova.test", phased.joinCode))).includes("già iniziato"));
  const late = await leagues.createLeague(userId("C"), "c@prova.test", "Tardi", { format: "hybrid", phases: [{ kind: "regular", format: "h2h", fromMatchday: 3, toMatchday: 3 }, { kind: "knockout", format: "h2h", fromMatchday: 4, toMatchday: 4 }] }, { startMatchday: 3, endMatchday: 4 });
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  const lateRow = fake.tables.private_leagues.find((item) => item.id === late.id)!;
  lateRow.is_sandbox ??= false;
  lateRow.end_matchday = 3;
  await leagues.joinLeague(userId("B"), "b@prova.test", late.joinCode);
  for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
  check("Con una giornata sola la lega a fasi non si avvia", (await championshipState(userId("C"), late.id)).nextMatchday === null
    && (await refusal(() => startChampionship(userId("C"), late.id))).includes("giornate"));
  const candidate = (teamId: string, tieBreak: number, realPoints: number) => ({ teamId, teamName: teamId, points: 9, tieBreak, realPoints, fantasyPoints: tieBreak, played: 3 });
  check("In coppa entra per prima chi ha più fantapunti a parità di punti", seedTeams([candidate("A", 200, 9), candidate("B", 230, 6)], 2, 2).join() === "B,A");

  // --- Una lega che giocava già può chiudere le iscrizioni senza perdere i risultati
  const played = await rows(LEAGUE);
  await startChampionship(userId("A"), LEAGUE);
  const kept = await rows(LEAGUE);
  check("Lega già in gioco: il via non cambia i risultati né l'inizio", JSON.stringify(played.map((row) => [row.fantasyTeamId, row.points])) === JSON.stringify(kept.map((row) => [row.fantasyTeamId, row.points]))
    && fake.tables.private_leagues[0].start_matchday === 1 && settingsOf(LEAGUE).h2h.started?.matchday === 3);
  check("Lega già in gioco: dal via non si entra", (await refusal(() => leagues.joinLeague(userId("E"), "e@prova.test", "SCONTRI2"))).includes("già iniziato"));
  await reopenChampionship(userId("A"), LEAGUE);
  check("Lega già in gioco: riaprendo non torna in attesa", settingsOf(LEAGUE).h2h.needsStart === false && settingsOf(LEAGUE).h2h.started === null);

  // Le verifiche che seguono partono dai dati di prima.
  for (const table of Object.keys(fake.tables)) fake.tables[table] = restore[table] ?? [];
}

export async function runH2hChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  // --- Il calendario, senza database
  for (const size of [2, 3, 4, 5, 6, 7, 8, 10, 12, 20]) {
    const teams = LETTERS.slice(0, size);
    const rounds = size % 2 === 0 ? size - 1 : size;
    const met = new Map<string, number>();
    let tidy = true;
    for (let matchday = 1; matchday <= rounds; matchday += 1) {
      const { pairs, bye } = roundRobin(teams, matchday);
      const seen = [...pairs.flatMap((pair) => [pair.home, pair.away]), ...(bye ? [bye] : [])];
      if (seen.length !== size || new Set(seen).size !== size || Boolean(bye) !== (size % 2 === 1)) tidy = false;
      for (const pair of pairs) {
        const key = [pair.home, pair.away].sort().join("-");
        met.set(key, (met.get(key) ?? 0) + 1);
      }
    }
    check(`${size} squadre: in ${rounds} giornate ognuna incontra tutte, una volta`, tidy && met.size === (size * (size - 1)) / 2 && [...met.values()].every((count) => count === 1), `${met.size} sfide diverse`);
  }
  const season = new Map<string, number>();
  for (let matchday = 1; matchday <= 38; matchday += 1) {
    for (const pair of roundRobin(LETTERS.slice(0, 8), matchday).pairs) {
      if (pair.home === "A" || pair.away === "A") {
        const other = pair.home === "A" ? pair.away : pair.home;
        season.set(other, (season.get(other) ?? 0) + 1);
      }
    }
  }
  check("Una stagione a 8 squadre: 7 avversari, ciascuno 5 o 6 volte", season.size === 7 && [...season.values()].every((count) => count === 5 || count === 6), JSON.stringify([...season]));
  check("Un ordine diverso dell'elenco non cambia le sfide", JSON.stringify(roundRobin(["C", "A", "B", "D"], 5)) === JSON.stringify(roundRobin(["A", "B", "C", "D"], 5)));
  check("Le leghe di prima tengono il vecchio abbinamento fino al cambio", parseH2hCalendar(undefined).since === ROUND_ROBIN_FROM
    && JSON.stringify(matchdayPairing(parseH2hCalendar(undefined), ["a", "b", "c", "d"], 3).pairs) === JSON.stringify([{ home: "c", away: "d" }, { home: "a", away: "b" }])
    && newH2hCalendar().since === 1);
  const frozen = freezeCalendar(newH2hCalendar(), ["A", "B", "C", "D"], 1, 5);
  const before = [1, 2, 3, 4, 5].map((matchday) => JSON.stringify(matchdayPairing(newH2hCalendar(), ["A", "B", "C", "D"], matchday)));
  const after = [1, 2, 3, 4, 5].map((matchday) => JSON.stringify(matchdayPairing(frozen!, ["0", "A", "B", "D"], matchday)));
  check("Giornate congelate: identiche anche se cambiano le squadre", JSON.stringify(before) === JSON.stringify(after));
  check("Le giornate successive usano le squadre di oggi", matchdayPairing(frozen!, ["A", "B"], 6).pairs.length === 1);
  check("Congelare due volte non cambia niente", freezeCalendar(frozen!, ["A", "B"], 1, 5) === null);
  const erased = { ...freezeCalendar(newH2hCalendar(), ["A", "B"], 1, 1)!, gone: { B: { "1": 80 } } };
  const awarded = headToHeadPoints(["A"], 1, new Map([["A", 70]]), undefined, erased);
  check("Contro una squadra cancellata il risultato resta quello", awarded.get("A") === 0, JSON.stringify([...awarded]));

  const withBands = buildOfficialRegulation("Prova", parseLeagueRules({ format: "h2h" }));
  const withoutBands = buildOfficialRegulation("Prova", parseLeagueRules({ format: "h2h", goalBands: [] }));
  check("Regolamento: con le soglie parla di gol, senza dice che vince chi fa più fantapunti", withBands.includes("diventano gol con le soglie") && !withBands.includes("vince chi fa più fantapunti") && withoutBands.includes("vince chi fa più fantapunti") && !withoutBands.includes("diventano gol"));
  const plain = headToHeadPoints(["A", "B"], 1, new Map([["A", 70.5], ["B", 70]]), []);
  check("Senza soglie basta mezzo punto per vincere", plain.get("A") === 3 && plain.get("B") === 0, JSON.stringify([...plain]));

  // --- Chi non ha un avversario sfida la media delle altre squadre
  const three = newH2hCalendar();
  const lonely = matchdayPairing(three, ["A", "B", "C"], 1).alone[0];
  const others = ["A", "B", "C"].filter((team) => team !== lonely);
  const versus = (mine: number, first: number, second: number, bands?: typeof DEFAULT_GOAL_BANDS) => headToHeadPoints(
    ["A", "B", "C"], 1, new Map([[lonely, mine], [others[0], first], [others[1], second]]), bands, three,
  ).get(lonely);
  check("Contro la media: sopra vince, pari pareggia, sotto perde", versus(70, 60, 66) === 3 && versus(63, 60, 66) === 1 && versus(62.5, 60, 66) === 0, `${versus(70, 60, 66)} ${versus(63, 60, 66)} ${versus(62.5, 60, 66)}`);
  check("Contro la media con le soglie gol si confrontano i gol", versus(70, 66, 72, DEFAULT_GOAL_BANDS) === 1 && versus(65, 66, 72, DEFAULT_GOAL_BANDS) === 0);
  check("La media è quella delle altre squadre", averageRival(lonely, ["A", "B", "C"], 1, new Map([[lonely, 100], [others[0], 60], [others[1], 66.5]]), three) === 63.25);
  const old = parseH2hCalendar(undefined);
  const oldAlone = matchdayPairing(old, ["A", "B", "C"], 3).alone[0];
  check("Nelle vecchie giornate il riposo vale ancora 3 punti", headToHeadPoints(["A", "B", "C"], 3, new Map(), undefined, old).get(oldAlone) === 3 && averageRival(oldAlone, ["A", "B", "C"], 3, new Map(), old) === null);

  // --- Il calendario nato al via del campionato, per tutta una stagione
  for (const size of [10, 9]) {
    const teams = LETTERS.slice(0, size);
    const launched = { ...newH2hCalendar(), since: 14, started: { matchday: 14, teams, fresh: true } };
    const met = new Map<string, number>();
    const rested = new Map<string, number>(teams.map((team) => [team, 0]));
    let tidy = true;
    for (let matchday = 14; matchday <= 38; matchday += 1) {
      const { pairs, alone } = matchdayPairing(launched, teams, matchday);
      if (pairs.length !== Math.floor(size / 2) || alone.length !== size % 2) tidy = false;
      for (const pair of pairs) {
        const key = [pair.home, pair.away].sort().join("-");
        met.set(key, (met.get(key) ?? 0) + 1);
      }
      for (const team of alone) rested.set(team, (rested.get(team) ?? 0) + 1);
    }
    const spread = (values: Iterable<number>) => {
      const list = [...values];
      return Math.max(...list) - Math.min(...list);
    };
    check(`${size} squadre dal via alla 38ª: tutte si incontrano, in modo equilibrato`, tidy && met.size === (size * (size - 1)) / 2 && spread(met.values()) <= 1 && spread(rested.values()) <= 1, `${met.size} sfide, ${JSON.stringify([...rested])}`);
    check(`${size} squadre: il calendario parte dal primo turno alla giornata del via`, JSON.stringify(matchdayPairing(launched, teams, 14).pairs) === JSON.stringify(roundRobin(teams, 1).pairs));
    const gone = teams[size - 1];
    const week = matchdayPairing(launched, teams, 20);
    const without = matchdayPairing(launched, teams.filter((team) => team !== gone), 20);
    const lost = week.pairs.find((pair) => pair.home === gone || pair.away === gone);
    check(`${size} squadre: se una esce le altre sfide restano, e il suo avversario sfida la media`, without.pairs.every((pair) => week.pairs.some((item) => item.home === pair.home && item.away === pair.away))
      && (!lost || without.alone.includes(lost.home === gone ? lost.away : lost.home)));
  }
  check("Il via scritto nelle impostazioni si rilegge", JSON.stringify(parseH2hCalendar({ since: 5, started: { matchday: 5, teams: ["A"], fresh: true }, needsStart: true })) === JSON.stringify({ since: 5, needsStart: false, started: { matchday: 5, teams: ["A"], fresh: true }, frozen: [], gone: {} }));
  check("Regolamento: il via, la media e lo spareggio", withBands.includes("sfida la media") && withBands.includes("dà il via") && withBands.includes("più fantapunti")
    && buildOfficialRegulation("Prova", parseLeagueRules({ format: "h2h", h2h: newH2hCalendar(true) })).includes("dal via non entra più nessuno")
    && !buildOfficialRegulation("Prova", parseLeagueRules({ format: "classic" })).includes("sfida la media"));

  // --- Sul finto database, con le funzioni vere di ingresso e uscita
  const fake = new FakeSupabase(seed());
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) delete process.env[name];

  try {
    const { computeLeagueSnapshot } = await import("../lib/server/saved-standings");
    const { joinLeague, removeParticipant } = await import("../lib/server/leagues");
    const { deleteOwnAccount } = await import("../lib/server/platform-users");
    const { loadH2hFixtures } = await import("../lib/server/h2h-fixtures");
    const { createAdminSupabase } = await import("../lib/supabase/admin");

    await runStartChecks(fake, check);

    const table = async () => new Map((await computeLeagueSnapshot(createAdminSupabase(), LEAGUE))!.rows.map((row) => [row.teamName, row.points]));
    const played = async () => {
      const weeks = await Promise.all([1, 2].map((matchday) => loadH2hFixtures(userId("A"), LEAGUE, matchday)));
      return weeks.map((week) => week.matches.map((match) => `${match.home.id}:${match.home.points} ${match.away.id}:${match.away.points}`).join(" | ")).join(" // ");
    };
    const same = (names: string[], left: Map<string, number>, right: Map<string, number>) => names.every((team) => left.get(`Squadra ${team}`) === right.get(`Squadra ${team}`));
    const show = (map: Map<string, number>) => JSON.stringify([...map]);

    const start = await table();
    const startMatches = await played();
    check("Prima di ogni cambio la classifica assegna punti partita", start.size === 4 && [...start.values()].reduce((sum, value) => sum + value, 0) >= 8, show(start));

    await joinLeague(userId("E"), "e@prova.test", "SCONTRI2");
    // Il database vero mette `is_sandbox = false` da solo; il finto no.
    for (const team of fake.tables.fantasy_teams) team.is_sandbox ??= false;
    const joined = await table();
    check("Entra una squadra: i punti di chi c'era non cambiano", joined.size === 5 && same(["A", "B", "C", "D"], start, joined), `${show(start)} → ${show(joined)}`);
    check("Entra una squadra: le sfide giocate restano le stesse", await played() === startMatches, await played());
    const next = await loadH2hFixtures(userId("A"), LEAGUE, 3);
    check("Dalla giornata da giocare il nuovo è in calendario", next.matches.length === 2 && next.alone.length === 1 && next.alone[0].versusAverage && next.matches.every((match) => match.home.points === null), JSON.stringify(next.matches.length));
    check("Il calendario personale copre tutte le giornate", next.mine.map((week) => week.number).join() === "1,2,3,4" && next.mine[0].points !== null && next.mine[2].points === null, JSON.stringify(next.mine));
    const newcomer = await loadH2hFixtures(userId("E"), LEAGUE, 3);
    check("Chi è entrato dopo non ha sfide nelle giornate di prima", newcomer.mine.map((week) => week.number).join() === "3,4", JSON.stringify(newcomer.mine));

    await removeParticipant(userId("A"), LEAGUE, teamId("C"));
    const removed = await table();
    check("Esce una squadra: i punti degli altri non cambiano", removed.size === 4 && same(["A", "B", "D"], start, removed), `${show(start)} → ${show(removed)}`);
    check("Esce una squadra: le sfide giocate restano le stesse", await played() === startMatches, await played());
    const withName = await loadH2hFixtures(userId("A"), LEAGUE, 1);
    check("Chi è uscito resta con il suo nome nelle sfide giocate", withName.matches.some((match) => [match.home.name, match.away.name].includes("Squadra C")));

    // La cancellazione dell'utente dal servizio di accesso qui non esiste: contano i dati di gioco.
    await deleteOwnAccount(userId("D")).catch(() => undefined);
    const gone = await table();
    check("Account cancellato: i punti degli altri non cambiano", !fake.tables.fantasy_teams.some((team) => team.id === teamId("D")) && same(["A", "B"], start, gone), `${show(start)} → ${show(gone)}`);
    const stored = (fake.tables.private_leagues[0].settings as { h2h: { gone: Record<string, Record<string, number>> }; format: string });
    check("Di chi è cancellato restano solo i fantapunti, e le altre impostazioni sono intatte", Object.keys(stored.h2h.gone[teamId("D")] ?? {}).join() === "1,2" && stored.format === "h2h", JSON.stringify(stored.h2h.gone));
    const anonymous = await loadH2hFixtures(userId("A"), LEAGUE, 2);
    check("Nelle vecchie sfide compare «Squadra eliminata»", anonymous.matches.some((match) => [match.home.name, match.away.name].includes("Squadra eliminata")), JSON.stringify(anonymous.matches));
  } finally {
    await fake.stop();
  }
  return { total, passed: total - failures.length, failures };
}

runH2hChecks().then((result) => {
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
}).catch((error: unknown) => {
  console.log(`- ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  console.log("FAILED 0/1");
  process.exit(1);
});
