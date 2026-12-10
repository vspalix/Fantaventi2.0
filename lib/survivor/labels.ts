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
