/**
 * Punti e voti come si leggono in tutta l'app: «931», «931,5», «71,62».
 * La virgola compare solo quando c'è qualcosa dopo: mai «931,0».
 */
export function formatNumber(value: number, digits = 2) {
  const text = value.toLocaleString("it-IT", { maximumFractionDigits: digits });
  // Un valore che arrotonda a zero si scrive «0», mai «-0».
  return text === "-0" ? "0" : text;
}
