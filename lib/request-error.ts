/**
 * Cosa scrivere quando una richiesta non va. Senza rete il browser dà un messaggio suo, in inglese
 * («Failed to fetch», su iPhone «Load failed»): non va mostrato. I messaggi del server restano com'erano.
 */
export function requestErrorText(error: unknown) {
  if (error instanceof TypeError) return "Connessione assente. Riprova.";
  // Risposta che non si legge (per esempio una pagina di errore al posto dei dati).
  if (error instanceof SyntaxError || !(error instanceof Error) || !error.message) return "Qualcosa non ha funzionato. Riprova.";
  return error.message;
}
