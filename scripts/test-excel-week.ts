// L'Excel dei voti si carica solo nella sua giornata: da un'altra non scrive niente.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import ExcelJS from "exceljs";
import { FakeSupabase, type Tables } from "./fake-supabase";

async function excel(title: string | null) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Fantacalcio");
  if (title) {
    const row = sheet.addRow([title]);
    sheet.mergeCells(row.number, 1, row.number, 13);
  }
  const club = sheet.addRow(["Atalanta"]);
  sheet.mergeCells(club.number, 1, club.number, 13);
  sheet.addRow(["Cod.", "Ruolo", "Nome", "Voto", "Gf", "Gs", "Rp", "Rs", "Rf", "Au", "Amm", "Esp", "Ass"]);
  sheet.addRow([101, "A", "Punta", 7, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

const OF_TEN = "Voti Fantacalcio 10ª giornata di campionato";

export async function runExcelWeekChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: { lineup_size: 11, bonus_malus: { goal: 3 } } }],
    seasons: [{ id: "season-1", ruleset_id: "ruleset-1", competition_id: "comp-1", code: "2026-27" }],
    gameweeks: [1, 10].map((number) => ({ id: `gw-${number}`, season_id: "season-1", number, status: "locked", deadline_at: "2026-11-01T12:00:00.000Z" })),
    players: [{ id: "player-1", external_ref: "101", competition_id: "comp-1", full_name: "Punta" }],
    player_gameweek_stats: [],
    vote_imports: [],
    fantasy_teams: [], private_leagues: [], private_league_members: [], player_registrations: [], roster_stints: [], lineups: [], lineup_slots: [],
    real_matches: [], team_gameweek_scores: [], lineup_player_scores: [],
  };
  const fake = new FakeSupabase(tables);
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  try {
    const { importVotes } = await import("../lib/server/import-votes");
    const load = async (week: number, title: string | null, fileName: string, replace = false) => {
      try {
        await importVotes("admin", { gameweekId: `gw-${week}`, source: { fileName, bytes: await excel(title) }, superAdmin: true, replace });
        return "";
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    };
    const untouched = () => tables.player_gameweek_stats.length === 0 && tables.vote_imports.length === 0;

    const wrong = await load(1, OF_TEN, "Voti_Fantacalcio_Stagione_2026_27_Giornata_10.xlsx", true);
    check("Il file della 10 non entra nella 1", /della giornata 10.*scelto la giornata 1\b/.test(wrong) && untouched(), wrong);
    const renamed = await load(1, OF_TEN, "Voti_Fantacalcio_Stagione_2026_27_Giornata_1.xlsx");
    check("Rinominare il file non basta", /della giornata 10/.test(renamed) && untouched(), renamed);
    const unknown = await load(1, null, "voti.xlsx");
    check("Senza giornata, né dentro né nel nome, non entra", /non trovo il numero/.test(unknown) && untouched(), unknown);
    const named = await load(1, null, "Voti_Giornata_10.xlsx");
    check("Senza titolo vale il nome del file", /della giornata 10/.test(named) && untouched(), named);
    const season = await load(10, OF_TEN, "Voti_Fantacalcio_Stagione_2025_26_Giornata_10.xlsx");
    check("Il file di un'altra stagione non entra", /stagione 2025\/26/.test(season) && untouched(), season);
    const right = await load(10, OF_TEN, "voti.xlsx");
    check("Il file giusto entra nella sua giornata", right === "" && tables.player_gameweek_stats.length === 1 && tables.player_gameweek_stats[0].gameweek_id === "gw-10", right);
  } finally {
    await fake.stop();
  }
  return { failures, total, passed: total - failures.length };
}

const direct = process.argv[1] && /test-excel-week\.ts$/.test(process.argv[1].replace(/\\/g, "/"));
if (direct) {
  runExcelWeekChecks().then((result) => {
    console.log(`Excel nella giornata giusta: ${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
    for (const failure of result.failures) console.log(`- ${failure}`);
    process.exit(result.failures.length === 0 ? 0 : 1);
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
