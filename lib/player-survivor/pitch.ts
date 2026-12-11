// Lettura delle risposte di PitchAPI, senza rete. I calciatori si abbinano al listone per nome.

export type ApiPlayer = { id: string; name: string; teamId: string };
export type ApiShot = { player?: { id: string }; event_type: string; is_on_target?: boolean; is_blocked?: boolean; is_own_goal?: boolean };
export type ApiEvent = { event_type: string; player?: { id: string } };

/** Soprannomi che il confronto per cognome non trova: listone → PitchAPI. */
const ALIASES: Record<string, string> = {
  "floriani mussolini": "romano floriani",
  valdepenas: "valde",
  "zambo anguissa": "frank anguissa",
  "goncalves p.": "pote",
  kouadio: "eddy kouadio",
};

const SPECIAL: Record<string, string> = { "ø": "o", "ł": "l", "đ": "d", "ß": "ss", "æ": "ae", "ı": "i", "ð": "d" };

export function plainName(value: string) {
  return value
    .toLowerCase()
    .replace(/[øłđßæıð]/g, (char) => SPECIAL[char])
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9. ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Il calciatore del listone tra quelli di una squadra; `null` se non c'è o non è sicuro. */
export function matchPlayer<T extends { name: string }>(listed: string, squad: T[]): T | null {
  const plain = plainName(listed);
  const tokens = (ALIASES[plain] ?? plain).split(" ");
  const initial = tokens.find((token) => token.endsWith("."))?.charAt(0);
  const surname = tokens.filter((token) => !token.endsWith("."));
  if (surname.length === 0) return null;
  const words = (player: T) => plainName(player.name).replace(/\./g, "").split(" ");
  let found = squad.filter((player) => surname.every((part) => words(player).includes(part)));
  if (found.length === 0) found = squad.filter((player) => words(player).join("").includes(surname.join("")));
  if (initial) {
    const same = found.filter((player) => plainName(player.name).startsWith(initial));
    if (same.length > 0) found = same;
  }
  return found.length === 1 ? found[0] : null;
}

/**
 * Gol, cartellini e tiri in porta di un calciatore. I gol si contano dai tiri (l'elenco degli eventi
 * ha dei doppioni); PitchAPI segna «in porta» anche i tiri murati, che qui non contano.
 */
export function playerNumbers(playerId: string, shots: ApiShot[], events: ApiEvent[]) {
  const own = shots.filter((shot) => shot.player?.id === playerId && !shot.is_own_goal);
  return {
    goals: own.filter((shot) => shot.event_type === "Goal").length,
    cards: events.filter((event) => /card/i.test(event.event_type) && event.player?.id === playerId).length,
    shots: own.filter((shot) => shot.is_on_target && !shot.is_blocked).length,
  };
}

/** Dati completi: tanti gol nei tiri quanti nel risultato. Altrimenti si riprova più tardi. */
export function matchReady(shots: ApiShot[], scoreHome: number | null, scoreAway: number | null) {
  return shots.length > 0 && scoreHome !== null && scoreAway !== null
    && shots.filter((shot) => shot.event_type === "Goal").length === scoreHome + scoreAway;
}

/** «2026-27» → «2026/2027». */
export function apiSeason(code: string) {
  const year = Number(code.slice(0, 4));
  return `${year}/${year + 1}`;
}
