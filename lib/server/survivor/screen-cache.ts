// La fotografia di un torneo per le sole schermate, ricordata per pochi secondi: con tanti giocatori
// insieme (o con la diretta) si legge una volta sola. Chi scrive legge sempre dal database.
// È uguale per tutti: cosa vede ognuno si decide dopo, con le viste.

const SECONDS = 15;
const copies = new Map<string, { at: number; value: Promise<unknown> }>();

/** Un salvataggio sulle tabelle dei giochi: le copie non valgono più. */
export function forgetScreens() {
  copies.clear();
}

/**
 * `since` è l'ora dell'ultimo salvataggio di chi guarda: una copia più vecchia non gli va bene,
 * anche se il salvataggio è passato da un'altra istanza del server.
 */
export function remembered<T>(id: string, since: number, load: () => Promise<T>): Promise<T> {
  const found = copies.get(id);
  if (found && Date.now() - found.at < SECONDS * 1000 && found.at > since) return found.value as Promise<T>;
  const entry = { at: Date.now(), value: load() };
  copies.set(id, entry);
  // Un errore non si ricorda: chi riprova legge di nuovo.
  entry.value.catch(() => {
    if (copies.get(id) === entry) copies.delete(id);
  });
  return entry.value;
}
