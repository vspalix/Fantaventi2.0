import { interventionLabel, LEAGUE_ACTIONS, type InterventionDetail } from "@/lib/admin-leagues";

// Nomi leggibili delle azioni salvate nel registro admin.
export const ACTION_LABEL: Record<string, string> = {
  "gameweek.recalculate": "Ricalcolo forzato di una giornata",
  "gameweek.calculate": "Calcolo punteggi di una giornata",
  "votes.recover": "Recupero voti della giornata",
  "votes.manual": "Modifica manuale dei voti",
  "match.postponed": "Rinvio di una partita",
  "match.hold": "Stato di una partita rinviata o sospesa",
  "gameweek.recalculate_partial": "Ricalcolo parziale di una giornata",
  "league.rules": "Cambio regole della lega",
  "league.expel": "Espulsione di un utente",
  "league.admin_grant": "Nomina di un admin di lega",
  "league.admin_revoke": "Revoca di un admin di lega",
  "league.code": "Cambio del codice invito",
  "league.undo": "Annullamento di un intervento su una lega",
  "league.points": "Correzione di un punteggio",
  "league.lineup": "Formazione inserita dall'admin",
  "games.alerts": "Avvisi «scegli la squadra» di Survivor o Last Man Standing",
  "pronostico.create": "Nuovo pronostico gratis",
  "pronostico.delete": "Cancellazione di un pronostico gratis",
  "user.delete": "Eliminazione di un account",
  "user.role": "Cambio ruolo di piattaforma",
  "user.password-link": "Link per reimpostare la password",
  "live.force": "Sync e ricalcolo forzati della giornata corrente",
  "sandbox.seed": "Generazione lega sandbox",
  "sandbox.simulate": "Simulazione giornate sandbox",
  "sandbox.reset": "Svuotamento sandbox",
};

export const AUDIT_AREAS = [
  { id: "leagues", label: "Leghe" },
  { id: "matchday", label: "Giornata" },
  { id: "users", label: "Utenti" },
  { id: "tests", label: "Prove" },
] as const;

export type AuditArea = (typeof AUDIT_AREAS)[number]["id"];

export function auditArea(action: string): AuditArea {
  if (action.startsWith("league.")) return "leagues";
  if (action.startsWith("user.")) return "users";
  if (action.startsWith("sandbox.")) return "tests";
  return "matchday";
}

/** Gli interventi che da soli dicono chi o cosa: per gli altri basta il nome dell'azione. */
const TELLING: string[] = [LEAGUE_ACTIONS.grant, LEAGUE_ACTIONS.revoke, LEAGUE_ACTIONS.code, LEAGUE_ACTIONS.expel, LEAGUE_ACTIONS.points, LEAGUE_ACTIONS.lineup];

export function auditText(action: string, detail: Record<string, unknown>) {
  const own = detail as InterventionDetail;
  // I vecchi interventi senza nomi (per esempio le espulsioni dalla schermata di lega) tengono il nome generico.
  if (TELLING.includes(action) && (own.name || own.teamName || own.to)) return interventionLabel({ action, detail: own });
  return ACTION_LABEL[action] ?? "Altra azione";
}
