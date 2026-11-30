// Le ultime risposte già viste, tenute sul dispositivo: tornando su una schermata si vedono
// subito, mentre arrivano quelle aggiornate. Solo in memoria: si svuota chiudendo l'app e
// quando cambia l'utente (vedi HomeCacheProvider).
const KEEP = 60;
const memory = new Map<string, unknown>();

export function recall<T>(key: string): T | null {
  return (memory.get(key) as T | undefined) ?? null;
}

export function remember(key: string, value: unknown) {
  memory.delete(key);
  // Oltre il limite esce la risposta usata da più tempo.
  if (memory.size >= KEEP) memory.delete(memory.keys().next().value as string);
  memory.set(key, value);
}

export function forget(key: string) {
  memory.delete(key);
}

export function forgetRemembered() {
  memory.clear();
}
