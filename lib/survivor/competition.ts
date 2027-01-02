// Lo stesso gioco su due campionati: Survivor (Serie A) e Last Man Standing (Premier).
import type { GameId } from "@/lib/games";

export type Competition = "serie-a" | "premier";

export type CompetitionInfo = {
  competition: Competition;
  game: GameId;
  name: string;
  /** Come si chiama il campionato nelle scritte. */
  league: string;
  /** La frase a effetto e la riga che la segue, sotto il nome del gioco. */
  slogan: string;
  sloganEn: string;
  pitch: string;
  path: string;
  adminPath: string;
};

export const COMPETITIONS: Record<Competition, CompetitionInfo> = {
  "serie-a": { competition: "serie-a", game: "survivor", name: "Survivor", league: "Serie A", slogan: "La Serie A non perdona", sloganEn: "Serie A shows no mercy", pitch: "Una squadra a turno, un errore e sei fuori. Ne resterà uno solo.", path: "/survivor", adminPath: "/admin/survivor" },
  premier: { competition: "premier", game: "lms", name: "Last Man Standing", league: "Premier", slogan: "Il brivido della Premier League", sloganEn: "The thrill of the Premier League", pitch: "Scegli, resisti, sopravvivi. Cadono tutti, tranne uno.", path: "/last-man-standing", adminPath: "/admin/last-man-standing" },
};

export function competitionOf(value: unknown): Competition {
  return value === "premier" ? "premier" : "serie-a";
}

/** La stagione di Premier in corso a una certa data: da luglio si passa alla successiva. */
export function premierSeason(now: number) {
  const date = new Date(now);
  const year = date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
}
