// Avvisi automatici «scegli la squadra» di Survivor e Last Man Standing: impostazioni e testi.
// Funzioni pure, usate sia dal server sia dal pannello admin.
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

export type SurvivorAlertSettings = {
  /** Interruttore generale dei due avvisi di questo gioco. */
  enabled: boolean;
  /** Il primo avviso parte tanti minuti prima della chiusura del turno. */
  leadMinutes: number;
  /** Secondo avviso, a LAST_CALL_MINUTES dalla chiusura, solo a chi non ha ancora scelto. */
  lastCall: boolean;
  title: string;
  body: string;
  lastTitle: string;
  lastBody: string;
};

export const ALERT_DEFAULT_LEAD = 180;
export const ALERT_MIN_LEAD = 60;
export const ALERT_MAX_LEAD = 48 * 60;
export const LAST_CALL_MINUTES = 30;
export const ALERT_TITLE_MAX = 60;
export const ALERT_BODY_MAX = 200;

/** Parole che si riempiono da sole nei testi. */
export const ALERT_WORDS: [string, string][] = [
  ["{closing}", "quando chiude, per esempio «oggi alle 20:45»"],
  ["{game}", "nome del gioco"],
];

export function defaultAlerts(competition: Competition): SurvivorAlertSettings {
  return {
    enabled: true,
    leadMinutes: ALERT_DEFAULT_LEAD,
    lastCall: true,
    title: `${COMPETITIONS[competition].name}: scegli la squadra`,
    body: "Non hai ancora scelto. Chiude {closing}: senza scelta ti assegniamo noi una squadra in ordine alfabetico.",
    lastTitle: `${COMPETITIONS[competition].name}: ultima chiamata`,
    lastBody: "Mancano 30 minuti e non hai ancora scelto. Chiude {closing}.",
  };
}

/** Gli stessi avvisi per chi legge in inglese: fissi, perché i testi cambiati dal pannello sono solo in italiano. */
export function englishAlert(closing: string, competition: Competition, lastCall: boolean) {
  const { name } = COMPETITIONS[competition];
  return lastCall
    ? { title: `${name}: last call`, body: `30 minutes left and you haven't picked yet. Picks close at ${closing}.` }
    : { title: `${name}: pick your team`, body: `You haven't picked yet. Picks close at ${closing}: if you don't pick, we assign you a team in alphabetical order.` };
}

function text(value: unknown, fallback: string, max: number) {
  const clean = typeof value === "string" ? value.trim() : "";
  return clean.length >= 2 && clean.length <= max ? clean : fallback;
}

/** Quello che si legge dal database, completato con i valori di partenza: non fallisce mai. */
export function cleanAlerts(competition: Competition, raw: unknown): SurvivorAlertSettings {
  const base = defaultAlerts(competition);
  const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const lead = Number(row.leadMinutes);
  return {
    enabled: typeof row.enabled === "boolean" ? row.enabled : base.enabled,
    leadMinutes: Number.isInteger(lead) && lead >= ALERT_MIN_LEAD && lead <= ALERT_MAX_LEAD ? lead : base.leadMinutes,
    lastCall: typeof row.lastCall === "boolean" ? row.lastCall : base.lastCall,
    title: text(row.title, base.title, ALERT_TITLE_MAX),
    body: text(row.body, base.body, ALERT_BODY_MAX),
    lastTitle: text(row.lastTitle, base.lastTitle, ALERT_TITLE_MAX),
    lastBody: text(row.lastBody, base.lastBody, ALERT_BODY_MAX),
  };
}

/** Quello che arriva dal pannello: ogni errore si dice, niente si corregge in silenzio. */
export function alertsIssue(input: unknown): string | null {
  const row = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (typeof row.enabled !== "boolean" || typeof row.lastCall !== "boolean") return "Interruttore non valido.";
  const lead = Number(row.leadMinutes);
  if (!Number.isInteger(lead) || lead < ALERT_MIN_LEAD || lead > ALERT_MAX_LEAD) {
    return `L'anticipo va da ${ALERT_MIN_LEAD} minuti a ${ALERT_MAX_LEAD / 60} ore.`;
  }
  for (const [key, label, max] of [
    ["title", "Il titolo", ALERT_TITLE_MAX],
    ["body", "Il testo", ALERT_BODY_MAX],
    ["lastTitle", "Il titolo dell'ultima chiamata", ALERT_TITLE_MAX],
    ["lastBody", "Il testo dell'ultima chiamata", ALERT_BODY_MAX],
  ] as const) {
    const value = typeof row[key] === "string" ? (row[key] as string).trim() : "";
    if (value.length < 2) return `${label} è obbligatorio.`;
    if (value.length > max) return `${label} è troppo lungo: al massimo ${max} caratteri.`;
  }
  return null;
}

export function fillAlert(template: string, values: { closing: string; game: string }) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key === "closing" || key === "game" ? values[key] : match));
}
