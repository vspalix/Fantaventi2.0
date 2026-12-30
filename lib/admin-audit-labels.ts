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
  "games.visibility": "Gioco mostrato o nascosto agli utenti",
  "games.pay": "Dati per i pagamenti cambiati",
  "games.telegram": "Gruppo Telegram cambiato",
  "message.send": "Messaggio inviato agli utenti",
  "pronostico.create": "Nuovo gioco bonus",
  "pronostico.delete": "Cancellazione di un gioco bonus",
  "user.delete": "Eliminazione di un account",
  "user.role": "Cambio ruolo di piattaforma",
  "user.password-link": "Link per reimpostare la password",
  "live.force": "Sync e ricalcolo forzati della giornata corrente",
  "sandbox.seed": "Generazione lega sandbox",
  "sandbox.simulate": "Simulazione giornate sandbox",
  "sandbox.reset": "Svuotamento sandbox",
  "sandbox.password": "Nuova password per le utenze di prova",
};

// Survivor e Last Man Standing salvano le loro azioni a parte: nel registro arrivano come «survivor.<tipo>».
const SURVIVOR_LABEL: Record<string, string | [string, string]> = {
  "tournament.created": "Nuovo torneo",
  "tournament.updated": "Torneo modificato",
  "tournament.opened": "Torneo aperto alle iscrizioni",
  "tournament.finished": "Torneo chiuso con i vincitori",
  "tournament.archived": "Torneo messo in archivio",
  "tournament.restored": "Torneo tolto dall'archivio",
  "turn.reopened": "Turno riaperto",
  "path.paid": ["Segnato «Pagato»", "Tolto il «Pagato»"],
  "path.excluded": ["Percorso escluso", "Percorso riammesso"],
  "path.rebuy": "Rientro concesso",
  "rebuy.paid": ["Rientro segnato «Pagato»", "Tolto il «Pagato» del rientro"],
  "path.admin": "Percorso aggiunto dall'admin",
  "path.referral": "Percorso cambiato tra quota e invito",
  "referral.linked": "Invito collegato",
  "referral.removed": "Invito tolto",
  "pick.admin": "Squadra scelta dall'admin",
};

/** Le azioni di Survivor fatte da un admin; le altre (iscrizioni, scelte) le fanno i giocatori. */
export const SURVIVOR_ADMIN_KINDS = Object.keys(SURVIVOR_LABEL);

function survivorText(kind: string, detail: Record<string, unknown>) {
  const label = SURVIVOR_LABEL[kind];
  if (!label) return "Altra azione";
  if (typeof label === "string") return label;
  const yes = detail.paid ?? detail.excluded;
  return yes === false ? label[1] : label[0];
}

export const AUDIT_AREAS = [
  { id: "leagues", label: "Leghe" },
  { id: "matchday", label: "Giornata" },
  { id: "games", label: "Giochi" },
  { id: "users", label: "Utenti" },
  { id: "messages", label: "Messaggi" },
  { id: "tests", label: "Prove" },
] as const;

export type AuditArea = (typeof AUDIT_AREAS)[number]["id"];

export function auditArea(action: string): AuditArea {
  if (action.startsWith("league.")) return "leagues";
  if (action.startsWith("user.")) return "users";
  if (action.startsWith("sandbox.")) return "tests";
  if (action.startsWith("message.")) return "messages";
  if (action.startsWith("survivor.") || action.startsWith("games.") || action.startsWith("pronostico.")) return "games";
  return "matchday";
}

/** Gli interventi che da soli dicono chi o cosa: per gli altri basta il nome dell'azione. */
const TELLING: string[] = [LEAGUE_ACTIONS.grant, LEAGUE_ACTIONS.revoke, LEAGUE_ACTIONS.code, LEAGUE_ACTIONS.expel, LEAGUE_ACTIONS.points, LEAGUE_ACTIONS.lineup];

export function auditText(action: string, detail: Record<string, unknown>) {
  if (action.startsWith("survivor.")) return survivorText(action.slice("survivor.".length), detail);
  if (action === "message.send" && typeof detail.title === "string" && detail.title) return `Messaggio inviato: «${detail.title}»`;
  const own = detail as InterventionDetail;
  // I vecchi interventi senza nomi (per esempio le espulsioni dalla schermata di lega) tengono il nome generico.
  if (TELLING.includes(action) && (own.name || own.teamName || own.to)) return interventionLabel({ action, detail: own });
  return ACTION_LABEL[action] ?? "Altra azione";
}
