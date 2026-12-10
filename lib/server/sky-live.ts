// Una lettura al minuto al massimo della pagina di Sky, tenuta in memoria: serve solo mentre si gioca.
import { realExternalCallsAllowed } from "@/lib/outbound";
import { reportError } from "@/lib/server/error-report";
import { SKY_PREMIER_URL } from "@/lib/server/premier";
import { SKY_CALENDAR_URL } from "@/lib/server/sky-calendar";
import { parseSkyScores, type SkyScore } from "@/lib/survivor/sky";
import type { Competition } from "@/lib/survivor/competition";

const KEEP_MS = 60_000;
const URLS: Record<Competition, string> = { "serie-a": SKY_CALENDAR_URL, premier: SKY_PREMIER_URL };
const last = new Map<Competition, { at: number; scores: Promise<SkyScore[]> }>();

async function read(competition: Competition): Promise<SkyScore[]> {
  try {
    const response = await fetch(URLS[competition], {
      cache: "no-store",
      headers: { "user-agent": "Fantaventi/1.0" },
      // Meglio senza diretta che con la schermata ferma.
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`Sky Sport ha risposto ${response.status}.`);
    return parseSkyScores(await response.text());
  } catch (error) {
    await reportError("FantaSurvivor: risultati in diretta", error);
    return [];
  }
}

export async function skyLiveScores(competition: Competition = "serie-a"): Promise<SkyScore[]> {
  // Sul PC le fonti esterne sono bloccate.
  if (!realExternalCallsAllowed()) return [];
  const known = last.get(competition);
  if (known && Date.now() - known.at < KEEP_MS) return known.scores;
  const scores = read(competition);
  last.set(competition, { at: Date.now(), scores });
  return scores;
}
