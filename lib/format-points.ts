/**
 * Punti e voti come si leggono in tutta l'app: «931», «931,5», «71,62».
 * La virgola compare solo quando c'è qualcosa dopo: mai «931,0».
 */
export function formatNumber(value: number, digits = 2) {
  return value.toLocaleString("it-IT", { maximumFractionDigits: digits });
}
