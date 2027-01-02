import type { Translate } from "@/lib/i18n/language";
import type { Invite, Path } from "./engine";
import { isReferralSlot } from "./rules";

/** Si numerano in ordine le vite che il giocatore ha; quella da referral lo dice. */
export function pathLabel(path: { playerId: string; slot: number }, paths: { playerId: string; slot: number }[]) {
  const number = paths.filter((other) => other.playerId === path.playerId && other.slot <= path.slot).length;
  return `Percorso ${number}${isReferralSlot(path.slot) ? " · referral" : ""}`;
}

/**
 * Grazie a quale iscritto è arrivato un percorso in regalo. Percorso e invito si salvano nello
 * stesso istante: è quello che li lega, senza colonne in più nel database.
 */
export function inviteOf(path: Pick<Path, "playerId" | "slot" | "createdAt">, invites: readonly Invite[] = []): Invite | null {
  if (!isReferralSlot(path.slot) || path.createdAt === undefined) return null;
  return invites.find((invite) => invite.inviterPlayerId === path.playerId && invite.qualifiedAt === path.createdAt) ?? null;
}

/** Chi si può indicare a mano per un giocatore: non sé stesso e non chi è stato invitato da altri. */
export function candidatesFor<T extends { playerId: string; inviterPlayerId: string | null }>(invitable: readonly T[], playerId: string) {
  return invitable.filter((other) => other.playerId !== playerId && (other.inviterPlayerId === null || other.inviterPlayerId === playerId));
}

/** Il nome di un percorso come si legge a schermo: nei dati resta sempre in italiano, perché fa anche da chiave. */
export function pathName(label: string, t: Translate) {
  return label.replace(/^Percorso /, t("Percorso ", "Entry "));
}

/** Lo stesso, corto: «P2». */
export function pathShort(label: string, t: Translate) {
  return label.replace(/^Percorso /, t("P", "E"));
}
