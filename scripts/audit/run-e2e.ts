import { FakeSupabase, build, LEAGUES } from "./e2e-giornata1";
import { oracle, type ORules, type OSlot } from "./oracle";

const SEASON = "season-1";
const GW = "gw-1";

const BASE: ORules = {
  goal: 3, assist: 1, yellow: -0.5, red: -1, penScored: 3, penMissed: -3, penSaved: 3, ownGoal: -2, conceded: -1,
  cleanSheet: 1, captain: 1, defense: true, fairPlay: 2.5, empty: 2.5, sixPolitical: true,
};
/** Le regole con cui si calcola ogni lega, scritte a mano dalle sue impostazioni. */
const LEAGUE_RULES: Record<string, ORules> = {
  "lega-default": BASE,
  "lega-capitano2": { ...BASE, captain: 2, cleanSheet: null },
  "lega-penalita": { ...BASE, sixPolitical: false },
};
/** Il regolamento di stagione, senza le regole di lega: quello con cui il calcolo ufficiale scrive il totale salvato. */
const SEASON_RULES: ORules = { ...BASE, cleanSheet: null };
const PENALTY: Record<string, number> = { "lega-penalita": -5 };

const r2 = (v: number) => Math.round((v + 1e-9) * 100) / 100;

async function main() {
  const built = build();
  const fake = new FakeSupabase(built.tables);
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "ALLOW_REAL_NOTIFICATIONS", "ALLOW_REAL_EXTERNAL_CALLS"]) delete process.env[name];
  const log = console.info; console.info = () => {};

  const { scoreOfficialGameweek } = await import("../../lib/server/live-score");
  const { fantasyPointsForLeague } = await import("../../lib/server/league-scores");

  const outcome = await scoreOfficialGameweek(GW);
  console.log("Calcolo ufficiale:", JSON.stringify(outcome));
  fake.tables.gameweeks[0].status = "scored";

  // Le formazioni come sono ora nel database (comprese quelle d'ufficio registrate dal calcolo).
  const slotsNow = new Map<string, OSlot[]>();
  const roleOf = new Map<string, "GK" | "DEF" | "MID" | "FWD">();
  for (const r of fake.tables.player_registrations) roleOf.set(String(r.player_id), r.role as never);
  for (const lu of fake.tables.lineups) {
    const rows = fake.tables.lineup_slots.filter((s) => s.lineup_id === lu.id);
    slotsNow.set(String(lu.fantasy_team_id), rows.map((s) => ({
      id: String(s.player_id), role: roleOf.get(String(s.player_id))!, captain: Boolean(s.is_captain) && s.is_starter !== false,
      vice: Boolean(s.is_vice_captain) && s.is_starter !== false, bench: s.is_starter === false ? Number(s.slot_order) : null,
    })));
  }
  console.log(`Squadre: ${fake.tables.fantasy_teams.length}, formazioni nel database dopo il calcolo: ${slotsNow.size} (senza formazione all'inizio: ${built.noLineup.length})`);

  const problems: string[] = [];
  const note = (text: string) => problems.push(text);
  let checks = 0;
  const same = (what: string, a: number | undefined, b: number | undefined) => {
    checks += 1;
    if (a === undefined || b === undefined || Math.abs(a - b) > 0.0051) note(`${what}: ${a} ≠ ${b}`);
  };

  const stored = new Map<string, Record<string, unknown>>();
  for (const row of fake.tables.team_gameweek_scores) stored.set(String(row.fantasy_team_id), row);

  const teamsByLeague = new Map<string, string[]>();
  for (const [team, league] of built.leagueOf) teamsByLeague.set(league, [...(teamsByLeague.get(league) ?? []), team]);

  const diffsClean: string[] = [];
  for (const league of LEAGUES) {
    const teams = teamsByLeague.get(league.id)!;
    const leaguePoints = await fantasyPointsForLeague(league.id, SEASON, teams, [{ id: GW, number: 1 }]);
    for (const team of teams) {
      const slots = slotsNow.get(team);
      const row = stored.get(team);
      if (!slots || !row) { note(`${team}: manca ${!slots ? "la formazione" : "il totale salvato"}`); continue; }
      const seasonCalc = oracle(slots, built.stats, SEASON_RULES);
      const leagueCalc = oracle(slots, built.stats, LEAGUE_RULES[league.id]);
      // 1) il totale salvato deve essere il calcolo di stagione
      same(`${team} totale salvato ↔ oracolo (regolamento di stagione)`, Number(row.total), seasonCalc.total);
      same(`${team} punti giocatori salvati ↔ oracolo`, Number(row.players_points), seasonCalc.players);
      same(`${team} capitano salvato ↔ oracolo`, Number(row.captain_modifier), seasonCalc.captainBonus);
      same(`${team} difesa salvata ↔ oracolo`, Number(row.defense_modifier), seasonCalc.defense);
      same(`${team} fair play salvato ↔ oracolo`, Number(row.fair_play), seasonCalc.fair);
      same(`${team} riserva salvata ↔ oracolo`, Number(row.reserve_points), seasonCalc.reserve);
      // 2) i punti per giocatore salvati
      const lps = fake.tables.lineup_player_scores.filter((r) => r.fantasy_team_id === team);
      const sumPlayers = r2(lps.reduce((s, r) => s + Number(r.player_points ?? 0), 0));
      same(`${team} somma dei giocatori salvati ↔ players_points`, sumPlayers, Number(row.players_points));
      // 3) i punti con le regole della lega
      const isOffice = fake.tables.lineups.find((l) => l.fantasy_team_id === team)?.origin === "office";
      const expectedLeague = PENALTY[league.id] !== undefined && (isOffice || !fake.tables.lineups.some((l) => l.fantasy_team_id === team))
        ? PENALTY[league.id] : leagueCalc.total;
      same(`${team} punti di lega ↔ oracolo (regole di ${league.id})`, leaguePoints.get(`${team}:${GW}`), expectedLeague);
      // 4) il totale salvato e quello di lega devono dire la stessa cosa
      const savedVsLeague = r2(Number(row.total) - (leaguePoints.get(`${team}:${GW}`) ?? NaN));
      if (Math.abs(savedVsLeague) > 0.0051) diffsClean.push(`${league.id} ${team}: salvato ${row.total} · lega ${leaguePoints.get(`${team}:${GW}`)} (Δ ${savedVsLeague})`);
    }
  }

  // --- Classifica come la costruisce la pagina della lega
  const { standingsFor } = await import("../../lib/server/league-hub");
  const { createAdminSupabase } = await import("../../lib/supabase/admin");
  const standingProblems: string[] = [];
  for (const league of LEAGUES) {
    const teams = teamsByLeague.get(league.id)!;
    const participants = teams.map((id) => ({ fantasyTeamId: id, userId: `${id}-user`, teamName: String(fake.tables.fantasy_teams.find((t) => t.id === id)?.name), displayName: "" }));
    const { rows } = await standingsFor(createAdminSupabase(), { id: league.id, seasonId: SEASON, startMatchday: 1 }, participants,
      fake.tables.gameweeks as never, Date.now(), new Set<number>());
    const leaguePoints = await fantasyPointsForLeague(league.id, SEASON, teams, [{ id: GW, number: 1 }]);
    for (const row of rows) {
      checks += 1;
      const want = leaguePoints.get(`${row.fantasyTeamId}:${GW}`) ?? 0;
      if (Math.abs(Number(row.points) - want) > 0.0051) standingProblems.push(`${league.id} ${row.fantasyTeamId}: in classifica ${row.points}, punti di lega ${want}`);
    }
    const order = rows.map((r) => Number(r.points));
    checks += 1;
    if (order.some((v, i) => i > 0 && v > order[i - 1])) standingProblems.push(`${league.id}: classifica non ordinata (${order.join(", ")})`);
    const ranks = rows.map((r) => r.rank);
    checks += 1;
    const expectedRank = rows.map((r, i) => (i > 0 && Number(rows[i - 1].points) === Number(r.points) ? -1 : i + 1));
    if (ranks.some((rk, i) => expectedRank[i] !== -1 && rk !== expectedRank[i])) standingProblems.push(`${league.id}: posizioni ${ranks.join(",")} attese ${expectedRank.join(",")}`);
  }
  console.log(`Classifica ↔ punti di lega: ${standingProblems.length} incongruenze`);
  for (const p of standingProblems) console.log("  -", p);

  // --- Dettaglio (audit) come lo apre l'admin di lega
  const { loadScoreAudit } = await import("../../lib/server/score-audit");
  const auditProblems: string[] = [];
  let audited = 0;
  for (const league of LEAGUES) {
    for (const team of teamsByLeague.get(league.id)!) {
      if (!slotsNow.has(team)) continue;
      try {
        const audit = await loadScoreAudit(`${league.id}-u0`, league.id, GW, team);
        audited += 1;
        const slots = slotsNow.get(team)!;
        const want = oracle(slots, built.stats, LEAGUE_RULES[league.id]);
        checks += 1;
        const isOffice = fake.tables.lineups.find((l) => l.fantasy_team_id === team)?.origin === "office";
        const expected = PENALTY[league.id] !== undefined && isOffice ? PENALTY[league.id] : want.total;
        if (Math.abs(audit.sum.total - want.total) > 0.0051) auditProblems.push(`${team}: dettaglio ${audit.sum.total} ≠ oracolo ${want.total}`);
        // La somma delle voci mostrate deve dare il totale mostrato.
        checks += 1;
        const parts = r2(audit.sum.playersPoints + audit.sum.captain + audit.sum.fairPlay + audit.sum.defense + audit.sum.reserve + audit.sum.correction);
        if (Math.abs(parts - audit.sum.total) > 0.0051) auditProblems.push(`${team}: le voci sommano ${parts}, il totale dice ${audit.sum.total}`);
        // La somma dei fantavoti dei giocatori mostrati deve essere i punti giocatori.
        checks += 1;
        const shown = r2(audit.players.filter((p) => p.source !== "bench").reduce((sum, p) => sum + (p.fantavoto ?? 0), 0));
        if (Math.abs(shown - audit.sum.playersPoints) > 0.0051) auditProblems.push(`${team}: giocatori mostrati ${shown} ≠ punti giocatori ${audit.sum.playersPoints}`);
        // Il confronto con il salvato è quello che l'admin vede come «differenza».
        if (audit.sum.delta !== null && Math.abs(audit.sum.delta) > 0.0051) auditProblems.push(`${team}: l'audit segnala una differenza di ${audit.sum.delta} rispetto al salvato (${audit.sum.storedTotal})`);
        if (PENALTY[league.id] !== undefined && isOffice && expected !== audit.sum.total) auditProblems.push(`${team}: formazione d'ufficio in lega con penalità: classifica ${expected}, dettaglio ${audit.sum.total}`);
      } catch (error) {
        auditProblems.push(`${team}: ${error instanceof Error ? error.message : error}`);
      }
    }
  }
  console.log(`Dettaglio aperto per ${audited} squadre, ${auditProblems.length} segnalazioni`);
  for (const p of auditProblems.slice(0, 40)) console.log("  -", p);

  // --- Premi di giornata (Pollo, Re dei Bonus): usano un calcolo loro, su titolari e panchina originali.
  // Si confronta, squadra per squadra, il numero che il premio usa con quello vero (chi ha giocato davvero).
  const weight = (id: string) => { const s = built.stats.get(id)!; return s.goals * 3 + s.assists + s.penScored * 3 + s.penSaved * 3; };
  let badgeTeams = 0; let wrongBench = 0; let wrongPlayed = 0; const examples: string[] = [];
  for (const league of LEAGUES) {
    for (const team of teamsByLeague.get(league.id)!) {
      const slots = slotsNow.get(team);
      if (!slots) continue;
      const pitch = new Set(oracle(slots, built.stats, LEAGUE_RULES[league.id]).onPitch);
      const voted = (id: string) => built.stats.get(id)?.voto != null;
      // Come lo calcola il premio: titolari originali con voto / panchina originale con voto.
      const codePlayed = slots.filter((s) => s.bench === null && voted(s.id)).reduce((sum, s) => sum + weight(s.id), 0);
      const codeBench = slots.filter((s) => s.bench !== null && voted(s.id)).reduce((sum, s) => sum + weight(s.id), 0);
      // Come sono andate davvero le cose.
      const truePlayed = slots.filter((s) => pitch.has(s.id) && voted(s.id)).reduce((sum, s) => sum + weight(s.id), 0);
      const trueBench = slots.filter((s) => !pitch.has(s.id) && s.bench !== null && voted(s.id)).reduce((sum, s) => sum + weight(s.id), 0);
      badgeTeams += 1; checks += 2;
      if (codeBench !== trueBench) { wrongBench += 1; if (examples.length < 4) examples.push(`${team}: «lasciati in panchina» ${codeBench}, ma ${codeBench - trueBench} di quei punti sono di panchinari entrati e già nel punteggio (vero: ${trueBench})`); }
      if (codePlayed !== truePlayed) { wrongPlayed += 1; if (examples.length < 4) examples.push(`${team}: «bonus in campo» ${codePlayed}, vero ${truePlayed}`); }
    }
  }
  console.log(`Premi di giornata: su ${badgeTeams} squadre, «punti lasciati in panchina» sbagliato in ${wrongBench}, «bonus in campo» sbagliato in ${wrongPlayed}`);
  for (const p of examples) console.log("  -", p);
  console.log(`Controlli eseguiti: ${checks}`);
  console.log(`Incongruenze rispetto all'oracolo: ${problems.length}`);
  for (const p of problems.slice(0, 40)) console.log("  -", p);
  console.log(`Squadre dove il totale SALVATO differisce dal totale di LEGA: ${diffsClean.length}/${fake.tables.fantasy_teams.length}`);
  for (const p of diffsClean.slice(0, 40)) console.log("  *", p);
  console.info = log;
  process.exit(0);
}

main().catch((error) => { console.error(error); process.exit(2); });
