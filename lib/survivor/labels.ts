import { REFERRAL_SLOT } from "./rules";

/** Si numerano in ordine le vite che il giocatore ha; quella da referral lo dice. */
export function pathLabel(path: { playerId: string; slot: number }, paths: { playerId: string; slot: number }[]) {
  const number = paths.filter((other) => other.playerId === path.playerId && other.slot <= path.slot).length;
  return `Percorso ${number}${path.slot === REFERRAL_SLOT ? " · referral" : ""}`;
}
