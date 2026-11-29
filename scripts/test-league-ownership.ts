// Presidenza e scioglimento: trasferire il ruolo o sciogliere la lega.
// Finto Supabase in memoria e dati inventati: nessun database vero, nessuna rete.
import { FakeSupabase, type Tables } from "./fake-supabase";

const SEASON = "season-1";
const LEAGUE = "league-1";

function seed(): Tables {
  return {
    seasons: [{ id: SEASON, ruleset_id: "ruleset-1", code: "2026" }],
    gameweeks: [],
    profiles: ["A", "B", "C"].map((team) => ({ id: `user-${team}`, display_name: team, platform_role: "member" })),
    fantasy_teams: ["A", "B", "C"].map((team) => ({ id: `team-${team}`, season_id: SEASON, user_id: `user-${team}`, name: `Squadra ${team}`, is_sandbox: false })),
    private_leagues: [{
      id: LEAGUE, name: "Lega di prova", join_code: "AAAA1111", season_id: SEASON, owner_user_id: "user-A",
      start_matchday: 1, end_matchday: 38, competition_format: "classic", is_sandbox: false, settings: {},
    }],
    private_league_members: ["A", "B", "C"].map((team) => ({ private_league_id: LEAGUE, fantasy_team_id: `team-${team}` })),
    league_delegates: [{ league_id: LEAGUE, user_id: "user-B", granted_by: "user-A" }],
    league_regulations: [{ league_id: LEAGUE }],
    league_feed: [{ league_id: LEAGUE }],
    user_notices: [],
  };
}

export async function runLeagueOwnershipChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  const tables = seed();
  const fake = new FakeSupabase(tables);
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";

  const fails = async (run: () => Promise<unknown>) => {
    try { await run(); return null; } catch (error) { return (error as { status?: number }).status ?? 500; }
  };

  try {
    const { transferOwnership, dissolveLeague } = await import("../lib/server/leagues");

    check("Un partecipante non può trasferire la presidenza", await fails(() => transferOwnership("user-C", LEAGUE, "user-C")) === 403);
    check("Non si trasferisce a chi non è nella lega", await fails(() => transferOwnership("user-A", LEAGUE, "user-X")) === 409);
    check("Non si trasferisce a sé stessi", await fails(() => transferOwnership("user-A", LEAGUE, "user-A")) === 409);
    check("Nessuna modifica dopo i rifiuti", tables.private_leagues[0].owner_user_id === "user-A");

    await transferOwnership("user-A", LEAGUE, "user-B");
    check("La presidenza passa al nuovo presidente", tables.private_leagues[0].owner_user_id === "user-B", String(tables.private_leagues[0].owner_user_id));
    check("Il vecchio presidente resta nella lega", tables.private_league_members.some((row) => row.fantasy_team_id === "team-A"));
    check("Il nuovo presidente non resta anche admin delegato", tables.league_delegates.length === 0);

    check("Il vecchio presidente non può più sciogliere", await fails(() => dissolveLeague("user-A", LEAGUE, "Lega di prova")) === 403);
    check("Dopo il rifiuto la lega c'è ancora", tables.private_leagues.length === 1);

    for (const wrong of ["", "sì", "conferma", "lega di prova", "Lega di prova ", "Lega"]) {
      check(`Nome sbagliato «${wrong}»: rifiutato`, await fails(() => dissolveLeague("user-B", LEAGUE, wrong)) === 409);
    }
    check("Dopo i nomi sbagliati la lega c'è ancora", tables.private_leagues.length === 1 && tables.private_league_members.length === 3);

    check("Registro delle azioni non scrivibile: lo scioglimento non parte", await fails(() => dissolveLeague("user-B", LEAGUE, "Lega di prova")) !== null);
    check("Senza registro la lega e i suoi dati restano", tables.private_leagues.length === 1 && tables.private_league_members.length === 3 && tables.league_feed.length === 1);

    tables.admin_audit_logs = [];
    await dissolveLeague("user-B", LEAGUE, "Lega di prova");
    const logged = tables.admin_audit_logs[0];
    const copy = (logged?.detail as { snapshot?: Record<string, Record<string, unknown>[] & { name?: string }> } | undefined)?.snapshot;
    check("Una riga nel registro, per lo scioglimento", tables.admin_audit_logs.length === 1 && logged?.action === "league.dissolve" && logged?.target_id === LEAGUE);
    check("Nel registro c'è la lega con nome e codice", (copy?.league as unknown as { name?: string; join_code?: string })?.name === "Lega di prova" && (copy?.league as unknown as { join_code?: string })?.join_code === "AAAA1111");
    check("Nel registro ci sono iscrizioni, regolamento e bacheca", copy?.private_league_members?.length === 3 && copy?.league_regulations?.length === 1 && copy?.league_feed?.length === 1);
    check("Nel registro ci sono le squadre dei partecipanti", copy?.fantasy_teams?.length === 3);
    check("Sciolta: la lega sparisce", tables.private_leagues.length === 0);
    check("Sciolta: spariscono iscrizioni, regolamento e bacheca",
      tables.private_league_members.length === 0 && tables.league_regulations.length === 0 && tables.league_feed.length === 0);
    check("Sciolta: le squadre dei giocatori restano", tables.fantasy_teams.length === 3);
    check("In locale l'avviso ai partecipanti è finto: nessuna riga scritta", tables.user_notices.length === 0);

    // Seconda lega, con l'invio consentito: tutti i partecipanti ricevono l'avviso nell'app.
    tables.private_leagues.push({
      id: "league-2", name: "Seconda lega", join_code: "BBBB2222", season_id: SEASON, owner_user_id: "user-A",
      start_matchday: 1, end_matchday: 38, competition_format: "classic", is_sandbox: false, settings: {},
    });
    for (const team of ["A", "B", "C"]) tables.private_league_members.push({ private_league_id: "league-2", fantasy_team_id: `team-${team}` });
    process.env.ALLOW_REAL_NOTIFICATIONS = "true";
    try {
      await dissolveLeague("user-A", "league-2", "Seconda lega");
    } finally {
      delete process.env.ALLOW_REAL_NOTIFICATIONS;
    }
    const notices = tables.user_notices;
    check("Avviso nell'app a tutti i partecipanti", notices.length === 3 && ["user-A", "user-B", "user-C"].every((id) => notices.some((row) => row.user_id === id)), String(notices.length));
    check("L'avviso dice quale lega è stata sciolta", notices.every((row) => String(row.title) === "Lega sciolta" && String(row.body).includes("Seconda lega")));
    check("Anche la seconda lega è sparita", !tables.private_leagues.some((row) => row.id === "league-2"));
  } finally {
    await fake.stop();
  }
  return { failures, total, passed: total - failures.length };
}

const direct = process.argv[1] && /test-league-ownership\.ts$/.test(process.argv[1].replace(/\\/g, "/"));
if (direct) {
  runLeagueOwnershipChecks().then((result) => {
    console.log(`Presidenza e scioglimento: ${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
    for (const failure of result.failures) console.log(`- ${failure}`);
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
