// Gioco bonus: regole. Uno per Survivor e uno per Last Man, staccati tra loro:
// gioca solo chi ha almeno un percorso attivo nel torneo («Ho pagato»), anche se poi viene eliminato;
// si entra dalla prima partita; chi sbaglia o non risponde è fuori, fino a quando l'admin ne fa partire un altro.
import { translator, type Language } from "@/lib/i18n/language";
import type { Competition } from "@/lib/survivor/competition";

export const MARKETS = { "1x2": "1 X 2", gol: "Gol / No Gol", ou: "Over / Under" } as const;
export type Market = keyof typeof MARKETS;

export const OU_LINES = [0.5, 1.5, 2.5, 3.5, 4.5] as const;

export type Choice = { id: string; label: string };

/** Come si scrive una soglia: «2,5», in inglese «2.5». */
const lineText = (line: number | null, language: Language) => String(line ?? 2.5).replace(".", language === "en" ? "." : ",");

export function isMarket(value: unknown): value is Market {
  return typeof value === "string" && Object.hasOwn(MARKETS, value);
}

export function choicesFor(market: Market, line: number | null, language: Language = "it"): Choice[] {
  const t = translator(language);
  if (market === "1x2") return [{ id: "1", label: "1" }, { id: "X", label: "X" }, { id: "2", label: "2" }];
  if (market === "gol") return [{ id: "gol", label: t("Gol", "Yes, both") }, { id: "nogol", label: t("No Gol", "No") }];
  return [{ id: "over", label: `Over ${lineText(line, language)}` }, { id: "under", label: `Under ${lineText(line, language)}` }];
}

export function choiceLabel(market: Market, line: number | null, id: string, language: Language = "it") {
  return choicesFor(market, line, language).find((item) => item.id === id)?.label ?? id;
}

export function questionFor(market: Market, line: number | null, language: Language = "it") {
  const t = translator(language);
  if (market === "1x2") return t("Chi vince?", "Who wins?");
  if (market === "gol") return t("Segnano tutte e due?", "Do both teams score?");
  return t(`Over o Under ${lineText(line, language)} gol?`, `Over or under ${lineText(line, language)} goals?`);
}

/** L'esito uscito, dal risultato finale. */
export function outcomeOf(market: Market, line: number | null, home: number, away: number) {
  if (market === "1x2") return home > away ? "1" : home < away ? "2" : "X";
  if (market === "gol") return home > 0 && away > 0 ? "gol" : "nogol";
  return home + away > (line ?? 2.5) ? "over" : "under";
}

export type PronosticoItem = {
  id: string;
  competition: Competition;
  /** Il numero del gioco bonus: quando ne parte uno nuovo tornano tutti in gioco. */
  edition: number;
  home: string;
  away: string;
  market: Market;
  line: number | null;
  /** Fino a quando si risponde: vedi `closingOf`. */
  closesAt: number;
  /** L'esito; null finché la partita non ha un risultato. */
  outcome: string | null;
  /** Partita rinviata o sospesa: non conta per nessuno. */
  voided: boolean;
};

/**
 * Si chiude insieme alla scelta della squadra del torneo: la prima chiusura dopo la pubblicazione.
 * Non dipende dall'orario della partita, che può cambiare; però a partita iniziata non si risponde mai.
 * Senza un torneo aperto vale il calcio d'inizio.
 */
export function closingOf(kickoffAt: number, publishedAt: number, turnDeadlines: readonly number[]) {
  const next = turnDeadlines.filter((deadline) => deadline > publishedAt);
  return Math.min(kickoffAt, ...next);
}

export function isOpen(item: Pick<PronosticoItem, "closesAt" | "outcome" | "voided">, now: number) {
  return item.outcome === null && !item.voided && now < item.closesAt;
}

/** Un percorso del torneo, per quel che serve qui: quando è stato attivato e se l'admin l'ha escluso. */
export type Membership = { claimed_at: string | null; excluded_at: string | null };

/** Partecipa al torneo chi ha almeno un percorso attivo e non escluso. Essere eliminati non conta. */
export function takesPart(paths: readonly Membership[]) {
  return paths.some((path) => path.claimed_at !== null && path.excluded_at === null);
}

/** Le risposte di chi può giocare. Quelle degli altri restano salvate: valgono appena premono «Ho pagato». */
export function onlyMembers<T>(people: ReadonlyMap<string, T>, members: ReadonlySet<string>): Map<string, T> {
  return new Map([...people].filter(([userId]) => members.has(userId)));
}

/** Quello che vede un giocatore. */
export type PronosticoView = PronosticoItem & {
  open: boolean;
  mine: string | null;
  /** Quanti ne ha indovinati. */
  right: number;
  /** Il primo sbagliato o saltato (`mine` nullo): da lì è fuori da questo gioco bonus. */
  eliminated: (PronosticoItem & { mine: string | null }) | null;
  /** Non ha mai risposto in questo gioco bonus, già iniziato: aspetta il prossimo. */
  late: boolean;
  /** Ha risposto almeno una volta in questo gioco bonus e non è stato eliminato. */
  playing: boolean;
};

/** Dopo aver salvato la squadra si propone il bonus: solo a chi può ancora rispondere e non l'ha fatto. */
export function shouldOffer(view: Pick<PronosticoView, "open" | "mine" | "closesAt"> | null, now: number) {
  return view !== null && view.open && view.mine === null && now < view.closesAt;
}

/** Quanti hanno giocato l'ultimo gioco bonus e quanti sono ancora vivi. Una mappa di risposte a persona. */
export function standingOf(items: readonly PronosticoItem[], people: Iterable<ReadonlyMap<string, string>>, now: number) {
  const edition = items.at(-1)?.edition;
  const current = items.filter((item) => item.edition === edition);
  let players = 0;
  let alive = 0;
  for (const answers of people) {
    if (!current.some((item) => answers.has(item.id))) continue;
    players += 1;
    if (!viewFor(current, answers, now)?.eliminated) alive += 1;
  }
  return { edition: edition ?? 1, players, alive };
}

/** Quanti hanno dato ogni risposta a quel pronostico. */
export function tallyOf(id: string, people: Iterable<ReadonlyMap<string, string>>) {
  const counts: Record<string, number> = {};
  for (const answers of people) {
    const choice = answers.get(id);
    if (choice) counts[choice] = (counts[choice] ?? 0) + 1;
  }
  return counts;
}

/** Le risposte degli altri restano segrete fino alla chiusura; di una partita rinviata non si mostrano. */
export function tallyVisible(item: Pick<PronosticoItem, "closesAt" | "outcome" | "voided">, now: number) {
  return !item.voided && !isOpen(item, now);
}

/**
 * `items` dal primo pubblicato all'ultimo. Contano solo quelli dell'ultimo gioco bonus.
 * Si entra solo rispondendo alla prima partita: chi arriva dopo aspetta il gioco bonus successivo.
 */
export function viewFor(items: readonly PronosticoItem[], answers: ReadonlyMap<string, string>, now: number): PronosticoView | null {
  const latest = items.at(-1);
  if (!latest) return null;
  let right = 0;
  let played = false;
  let eliminated: PronosticoView["eliminated"] = null;
  for (const item of items) {
    if (item.edition !== latest.edition || item.voided) continue;
    const mine = answers.get(item.id) ?? null;
    if (mine) played = true;
    const missed = !mine && !isOpen(item, now);
    const wrong = mine !== null && item.outcome !== null && mine !== item.outcome;
    if (missed || wrong) {
      eliminated = { ...item, mine };
      break;
    }
    if (mine && item.outcome !== null) right += 1;
  }
  const playing = !eliminated && items.some((item) => item.edition === latest.edition && answers.has(item.id));
  return { ...latest, open: !eliminated && isOpen(latest, now), mine: answers.get(latest.id) ?? null, right, eliminated, late: eliminated !== null && !played, playing };
}
