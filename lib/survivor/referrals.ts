// Quante persone ha portato ciascuno, torneo per torneo. Conta la persona (non i suoi percorsi),
// e solo quando l'organizzatore ha segnato «Pagato» la sua quota: «Ho pagato» da solo non basta.
import type { Snapshot } from "./engine";
import { isReferralSlot } from "./rules";

export type Brought = {
  inviterPlayerId: string;
  /** Portati e con la quota confermata. */
  confirmed: string[];
  /** Iscritti col suo codice, in attesa che il pagamento sia confermato. */
  waiting: string[];
};

/** `started`: a torneo iniziato chi non ha premuto «Ho pagato» non può più contare. */
export function broughtBy(snapshot: Pick<Snapshot, "players" | "paths" | "invites">, started: boolean): Map<string, Brought> {
  const playerOf = new Map(snapshot.players.flatMap((player) => (player.userId ? [[player.userId, player.id] as const] : [])));
  const found = new Map<string, Brought>();
  for (const invite of snapshot.invites ?? []) {
    const invitee = playerOf.get(invite.inviteeUserId);
    // La quota è quella di un percorso a pagamento: un regalo non è un pagamento.
    const quotas = snapshot.paths.filter((path) => path.playerId === invitee && !isReferralSlot(path.slot) && !path.removed);
    const paid = quotas.some((path) => path.paid);
    if (!paid && !quotas.some((path) => !path.unclaimed || !started)) continue;
    const row = found.get(invite.inviterPlayerId) ?? { inviterPlayerId: invite.inviterPlayerId, confirmed: [], waiting: [] };
    (paid ? row.confirmed : row.waiting).push(invite.inviteeName);
    found.set(invite.inviterPlayerId, row);
  }
  return found;
}

export type RankingRow = { playerId: string; position: number; name: string; email: string | null; confirmed: string[]; waiting: string[] };

/** La classifica degli inviti: chi ha portato lo stesso numero sta nella stessa posizione. */
export function inviteRanking(snapshot: Pick<Snapshot, "players" | "paths" | "invites">, started: boolean): RankingRow[] {
  const players = new Map(snapshot.players.map((player) => [player.id, player]));
  const rows = [...broughtBy(snapshot, started).values()].map((row) => ({
    playerId: row.inviterPlayerId,
    name: players.get(row.inviterPlayerId)?.name ?? "Giocatore",
    email: players.get(row.inviterPlayerId)?.email ?? null,
    confirmed: [...row.confirmed].sort((a, b) => a.localeCompare(b, "it")),
    waiting: [...row.waiting].sort((a, b) => a.localeCompare(b, "it")),
  })).sort((a, b) => b.confirmed.length - a.confirmed.length || a.name.localeCompare(b.name, "it"));
  return rows.map((row) => ({ ...row, position: rows.findIndex((other) => other.confirmed.length === row.confirmed.length) + 1 }));
}
