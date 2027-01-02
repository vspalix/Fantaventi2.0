import { translator, type Language } from "@/lib/i18n/language";
import { messageIn } from "@/lib/i18n/messages";

/**
 * Cosa scrivere quando una richiesta non va. Senza rete il browser dà un messaggio suo, in inglese
 * («Failed to fetch», su iPhone «Load failed»): non va mostrato. I messaggi del server arrivano già nella lingua giusta.
 */
export function requestErrorText(error: unknown, language: Language = "it") {
  const t = translator(language);
  if (error instanceof TypeError) return t("Connessione assente. Riprova.", "No connection. Please try again.");
  // Risposta che non si legge (per esempio una pagina di errore al posto dei dati).
  if (error instanceof SyntaxError || !(error instanceof Error) || !error.message) return t("Qualcosa non ha funzionato. Riprova.", "Something went wrong. Please try again.");
  return messageIn(language, error.message);
}
