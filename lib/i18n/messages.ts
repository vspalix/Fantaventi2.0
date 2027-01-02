// I messaggi che il server scrive in italiano, con il loro inglese. Si traducono in un punto solo, quando
// partono verso lo schermo (`apiError`). `scripts/test-languages.ts` controlla che non ne manchi nessuno.
import { EMAIL_TAKEN, EMAIL_TAKEN_EN } from "@/lib/email-taken";
import type { Language } from "@/lib/i18n/language";
import { COMPETITIONS } from "@/lib/survivor/competition";
import { FREE_REBUY_UNTIL, LAST_REBUY_TURN } from "@/lib/survivor/rules";

const ENGLISH: Record<string, string> = {
  // Guasti e accesso
  "Qualcosa non ha funzionato dalla nostra parte. Riprova tra poco.": "Something went wrong on our side. Please try again shortly.",
  "La richiesta non è arrivata per intero. Ricarica la pagina e riprova.": "Your request didn't come through completely. Reload the page and try again.",
  "In questo momento non riusciamo a verificare il tuo accesso. Riprova tra poco.": "We can't check your sign-in right now. Please try again shortly.",
  "Accesso richiesto.": "Please sign in first.",
  // Registrazione
  [EMAIL_TAKEN]: EMAIL_TAKEN_EN,
  "Questo username è già in uso.": "This username is already taken.",
  "Registrazione non riuscita.": "Sign-up failed.",
  "Lo username deve avere da 3 a 20 lettere, numeri, punti, trattini o underscore.": "Your username must be 3 to 20 letters, numbers, dots, hyphens or underscores.",
  "Il testo non è accettato: contiene un termine non ammesso.": "This text can't be used: it contains a word that isn't allowed.",
  "Inserisci un'email valida.": "Enter a valid email address.",
  "Ripeti l'email nel secondo campo.": "Repeat your email in the second field.",
  "Le due email non coincidono.": "The two emails don't match.",
  "La password deve avere almeno 8 caratteri.": "Your password must be at least 8 characters long.",
  "Le due password non coincidono.": "The two passwords don't match.",
  "Il nome deve avere tra 2 e 40 lettere.": "Your first name must be 2 to 40 letters long.",
  "Il cognome deve avere tra 2 e 40 lettere.": "Your last name must be 2 to 40 letters long.",
  "Scrivi nome e cognome.": "Enter your first and last name.",
  "Il numero di telefono non è valido: correggilo oppure lascia il campo vuoto.": "This phone number isn't valid: correct it or leave the field empty.",
  "Per registrarti accetta la privacy e il regolamento.": "To sign up, please accept the privacy notice and the rules.",
  "Per salvare nome, telefono ed email esegui profile_identity.sql.": "Something went wrong on our side. Please try again shortly.",
  // Account
  "Profilo non trovato. Esci, accedi di nuovo e riprova.": "Profile not found. Sign out, sign in again and retry.",
  "Lingua non valida.": "This language isn't available.",
  "Qualche informazione non si è caricata. Ricarica la pagina tra poco.": "Some information didn't load. Reload the page in a moment.",
  "Azione non prevista.": "This action isn't available.",
  // Survivor: entrare e pagare
  "Torneo non trovato.": "Tournament not found.",
  "Le iscrizioni non sono aperte.": "Entries aren't open.",
  "Il torneo è già iniziato: non si può più entrare.": "The tournament has already started: you can't join any more.",
  "Codice invito non trovato. Controllalo, oppure lascia il campo vuoto.": "Invitation code not found. Check it, or leave the field empty.",
  "Questo percorso non è tuo.": "This entry isn't yours.",
  "Questo percorso è stato escluso dal torneo.": "This entry has been removed from the tournament.",
  "Il torneo non è in corso.": "The tournament isn't running.",
  "Il torneo è già iniziato: questo percorso non partecipa.": "The tournament has already started: this entry isn't taking part.",
  "Prima entra nella competizione.": "Join the competition first.",
  "Il torneo è già iniziato: non si aggiungono percorsi.": "The tournament has already started: you can't add entries.",
  "Hai già il massimo dei percorsi a pagamento.": "You already have the maximum number of paid entries.",
  "Non riesco a creare il codice invito. Riprova.": "We couldn't create your invitation code. Please try again.",
  "Percorso non trovato.": "Entry not found.",
  // Survivor: scegliere la squadra
  "In questo momento non si può scegliere.": "You can't pick right now.",
  "Hai già usato questa squadra in questo percorso.": "You've already used this team in this entry.",
  "Il torneo non è ancora aperto.": "The tournament isn't open yet.",
  "Prima di giocare premi «Ho pagato».": "Tap “I've paid” before playing.",
  "Questo percorso è stato eliminato.": "This entry has been knocked out.",
  "Il turno non è ancora pronto.": "The round isn't ready yet.",
  "Le scelte di questo turno sono chiuse.": "Picks for this round are closed.",
  "Questa squadra non gioca in questo turno.": "This team isn't playing in this round.",
  "La partita di questa squadra è rinviata: scegline un'altra.": "This team's match is postponed: pick another one.",
  // Survivor: rientrare
  "Il percorso è escluso dal torneo.": "This entry has been removed from the tournament.",
  "Il percorso è ancora in gioco.": "This entry is still in.",
  "Il turno successivo non è ancora in calendario.": "The next round isn't scheduled yet.",
  // Ambassador
  "Questo codice è già preso: scegline un altro.": "This code is already taken: choose another one.",
  "Gli Ambassador non sono ancora attivi.": "The Ambassador programme isn't active yet.",
  "Hai già inviato la richiesta.": "You've already sent your request.",
  "Ora non puoi più diventare Ambassador: il torneo è iniziato o hai già un percorso in regalo.": "You can no longer become an Ambassador: the tournament has started or you already have a free entry.",
  "Servono nome, cognome e cellulare.": "First name, last name and mobile number are required.",
  "Il codice deve avere da 4 a 20 lettere o numeri.": "The code must be 4 to 20 letters or numbers.",
  // Gioco bonus
  "Questo pronostico non c'è più.": "This prediction is no longer available.",
  "Il gioco bonus è già iniziato: entri dal prossimo.": "The bonus game has already started: you can join the next one.",
  "Sei stato eliminato dal gioco bonus.": "You're out of the bonus game.",
  "C'è un pronostico più nuovo: ricarica la pagina.": "There's a newer prediction: reload the page.",
  "Il tempo per rispondere è finito.": "Time to answer is up.",
  "Scelta non prevista.": "This choice isn't available.",
  "È passata la chiusura del turno successivo.": "The next round has already closed.",
  // Sito in pausa o database non pronto
  "Manutenzione in corso. Puoi consultare la lega: formazioni e mercati restano chiusi fino alla fine del calcolo.": "Maintenance in progress. You can look around, but picks and line-ups stay closed until it's finished.",
  "Il database di Survivor non è ancora pronto.": "Something went wrong on our side. Please try again shortly.",
  "Il database del pronostico non è ancora pronto.": "Something went wrong on our side. Please try again shortly.",
  // Con un numero o il nome del gioco dentro: si scrivono come li compone il server.
  [`Dopo il turno ${LAST_REBUY_TURN} non si rientra più.`]: `After round ${LAST_REBUY_TURN} you can't get back in.`,
  [`Dal turno ${FREE_REBUY_UNTIL + 1} al ${LAST_REBUY_TURN} si rientra una volta sola per percorso.`]: `From round ${FREE_REBUY_UNTIL + 1} to ${LAST_REBUY_TURN} you can get back in only once per entry.`,
  ...Object.fromEntries(Object.values(COMPETITIONS).flatMap(({ name }) => [
    [`${name} non è ancora aperto.`, `${name} isn't open yet.`],
    [`Il gioco bonus è per chi partecipa a ${name}: iscriviti e premi «Ho pagato».`, `The bonus game is for people playing ${name}: join and tap “I've paid”.`],
  ])),
};

export function hasEnglish(message: string) {
  return Object.hasOwn(ENGLISH, message);
}

/** Un messaggio senza traduzione resta in italiano: meglio di niente. */
export function messageIn(language: Language, message: string) {
  return language === "en" && hasEnglish(message) ? ENGLISH[message] : message;
}
