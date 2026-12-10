import { reportError } from "@/lib/server/error-report";
import { advanceAll } from "./service";
import { DB_NOT_READY } from "./store";

/** I due giochi, con la sveglia dei voti: chiude i turni scaduti e risolve quelli con i risultati. */
export async function advanceSurvivorSafely() {
  try {
    await advanceAll();
  } catch (error) {
    // Finché le tabelle non ci sono, non è un guasto.
    if (error instanceof Error && error.message === DB_NOT_READY) return;
    await reportError("FantaSurvivor: giro automatico", error);
  }
}
