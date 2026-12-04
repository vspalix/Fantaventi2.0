// Una lettura al minuto al massimo della pagina di Sky, tenuta in memoria: serve solo mentre si gioca.
import { realExternalCallsAllowed } from "@/lib/outbound";
import { reportError } from "@/lib/server/error-report";
import { SKY_CALENDAR_URL } from "@/lib/server/sky-calendar";
import { parseSkyScores, type SkyScore } from "@/lib/survivor/sky";

const KEEP_MS = 60_000;
let last: { at: number; scores: Promise<SkyScore[]> } | null = null;

async function read(): Promise<SkyScore[]> {
  try {
    const response = await fetch(SKY_CALENDAR_URL, {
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

export async function skyLiveScores(): Promise<SkyScore[]> {
  // Sul PC le fonti esterne sono bloccate.
  if (!realExternalCallsAllowed()) return [];
  if (!last || Date.now() - last.at >= KEEP_MS) last = { at: Date.now(), scores: read() };
  return last.scores;
}
