/**
 * Fa partire subito una lettura che si userà più avanti. L'eventuale errore non si perde:
 * arriva a chi la aspetta. Qui si evita solo che Node lo consideri «non gestito» nel frattempo,
 * o quando la schermata si ferma prima per un altro motivo.
 */
export function early<T>(reading: Promise<T>): Promise<T> {
  reading.catch(() => undefined);
  return reading;
}
