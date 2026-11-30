// Scritte e dettagli delle schermate: giornata «in corso», classifica in attesa,
// barra in basso senza leghe, schede dei calciatori. Nessun database, nessuna rete.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { formatNumber } from "@/lib/format-points";
import { newH2hCalendar } from "@/lib/h2h";
import { defaultPhases } from "@/lib/league-rules";
import { firstCountedMatchday, leagueTabWanted, needsLeagueTitle, roundNote } from "@/lib/screen-notes";

function read(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

export function runScreenNoteChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  check("La giornata cominciata è «in corso»", roundNote(true, "live") === " · in corso");
  check("La giornata che deve ancora cominciare è la «prossima»", roundNote(true, "countdown") === " · prossima");
  check("A campionato finito nessuna nota", roundNote(true, "none") === "");
  check("Le altre giornate non hanno note", roundNote(false, "live") === "" && roundNote(false, "countdown") === "");

  const classic = { phases: defaultPhases("classic", 14, 38), h2h: newH2hCalendar(false) };
  check("La classifica aspetta la giornata di inizio della lega", firstCountedMatchday(14, classic) === 14, String(firstCountedMatchday(14, classic)));
  const duel = { phases: defaultPhases("h2h", 3, 38), h2h: { ...newH2hCalendar(false), started: { matchday: 17, teams: ["a", "b"], fresh: true } } };
  check("Con il via dato dopo, aspetta la giornata del via", firstCountedMatchday(3, duel) === 17, String(firstCountedMatchday(3, duel)));
  check("Il via non conta in una lega senza scontri diretti", firstCountedMatchday(14, { ...duel, phases: classic.phases }) === 14);

  check("Le tre voci della barra spiegano perché serve una lega", ["formazione", "risultati", "classifica"].every((tab) => {
    const wanted = leagueTabWanted(tab);
    return wanted !== null && needsLeagueTitle(wanted).includes("dentro una lega");
  }));
  check("Un valore inventato nell'indirizzo non mostra niente", leagueTabWanted("toString") === null && leagueTabWanted("altro") === null && leagueTabWanted(undefined) === null && leagueTabWanted(["formazione"]) === null);

  const choice = read("app/globals.css").split("\n").find((line) => line.startsWith(".player.player-choice {")) ?? "";
  check("Le schede dei calciatori hanno il bordo dell'app, non quello del browser", /border:\s*1px solid var\(--line\)/.test(choice), choice.trim());
  const standings = read("components/leagues/LeagueHub.tsx");
  check("La classifica non scrive una giornata fissa", !standings.includes("In attesa della giornata 1\""));

  const shown = [931, 931.5, 71.615, 0, -5, 6].map((value) => formatNumber(value)).join(" ");
  check("I numeri interi si leggono senza virgola, gli altri con", shown === "931 931,5 71,62 0 -5 6", shown);
  check("In Dashboard le medie hanno al massimo un decimale", formatNumber(68.75, 1) === "68,8" && formatNumber(72, 1) === "72");
  const screens = ["components/home/HomeDashboard.tsx", "components/leagues/LeagueHub.tsx", "components/leagues/MatchdayResults.tsx", "components/leagues/H2hFixtures.tsx", "components/leagues/CupBracket.tsx", "components/lineups/CompactLineup.tsx", "lib/server/home-board.ts"];
  const forced = screens.filter((file) => read(file).includes("minimumFractionDigits"));
  check("Nessuna schermata aggiunge «,0» per forza", forced.length === 0, forced.join(", "));

  return { total, passed: total - failures.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runScreenNoteChecks();
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
}
