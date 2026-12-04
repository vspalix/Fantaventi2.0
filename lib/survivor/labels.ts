import { REFERRAL_SLOT } from "./rules";

export function pathLabel(slot: number) {
  return slot === REFERRAL_SLOT ? "Percorso regalo" : `Percorso ${slot}`;
}
