import type { BoardTeam, RoundBoard } from "./board";

/** Una riga della cronaca: cosa sta succedendo a chi ha scelto quella squadra. */
export type ChronicleLine = {
  id: string;
  name: string;
  /** «ha vinto», «sta pareggiando»… */
  what: string;
  /** «40 salvi», «27 fuori», «57 in bilico». */
  count: string;
  tone: "safe" | "out" | "risk";
  score: string | null;
  paths: number;
};

export type Chronicle = {
  lines: ChronicleLine[];
  /** Percorsi la cui squadra non è ancora scesa in campo. */
  waiting: number;
};

/** Persa o pareggiata: il risultato lo dice la partita della squadra. */
function beaten(team: BoardTeam, matches: RoundBoard["matches"]) {
  const match = matches.find((item) => item.homeId === team.id || item.awayId === team.id);
  if (!match || match.homeGoals === null || match.awayGoals === null) return "non ha vinto";
  return match.homeGoals === match.awayGoals ? "ha pareggiato" : "ha perso";
}

/** Le squadre che hanno già detto qualcosa (finite o in campo), da quella che pesa di più. */
export function chronicleOf(round: RoundBoard): Chronicle {
  const lines: ChronicleLine[] = [];
  let waiting = 0;
  for (const team of round.teams) {
    const line = { id: team.id, name: team.name, paths: team.paths, score: team.playing?.score ?? team.match };
    if (team.outcome === "won") lines.push({ ...line, what: "ha vinto", count: team.paths === 1 ? "1 salvo" : `${team.paths} salvi`, tone: "safe" });
    else if (team.outcome === "postponed") lines.push({ ...line, what: "rinviata", count: team.paths === 1 ? "1 salvo" : `${team.paths} salvi`, tone: "safe" });
    else if (team.outcome === "lost") lines.push({ ...line, what: beaten(team, round.matches), count: `${team.paths} fuori`, tone: "out" });
    else if (team.playing) {
      const what = { ahead: "sta vincendo", level: "sta pareggiando", behind: "sta perdendo" }[team.playing.standing];
      lines.push({ ...line, what, count: `${team.paths} in bilico`, tone: team.playing.standing === "ahead" ? "safe" : "risk" });
    } else waiting += team.paths;
  }
  lines.sort((left, right) => right.paths - left.paths || left.name.localeCompare(right.name, "it"));
  return { lines, waiting };
}
