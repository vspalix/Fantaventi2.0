"use client";

import { useState } from "react";
import { AdminSheet } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { useShown } from "@/components/ShowMore";
import { AVAILABILITY_STATES, filterPlayers, LIST_ROLES, type CurrentMark, type ListPlayer, type ListRole } from "@/lib/admin-players";
import type { AvailabilityStatus } from "@/lib/availability-providers";

export const ROLE_KEY = { P: "GK", D: "DEF", C: "MID", A: "FWD" } as const;

export function RoleChip({ role }: { role: ListRole }) {
  return <span className="role-chip" data-role={ROLE_KEY[role]}>{role}</span>;
}

/** Cerca un calciatore tra gli attivi del listone: immediato, senza chiedere al server. */
export function PlayerPicker({ players, initialQuery = "", onPick }: { players: ListPlayer[]; initialQuery?: string; onPick: (player: ListPlayer) => void }) {
  const [query, setQuery] = useState(initialQuery);
  const found = query.trim().length < 2
    ? []
    : filterPlayers(players, { query, role: "", club: "", status: "active" }).filter((player) => player.status === "active");
  const list = useShown(found, 8);
  return (
    <>
      <label className="adm-field">
        <span>Cerca nel listone</span>
        <input type="search" value={query} placeholder="Nome o squadra" autoComplete="off" onChange={(event) => setQuery(event.target.value)} />
      </label>
      {query.trim().length >= 2 && found.length === 0 ? <p className="sa-muted">Nessun calciatore trovato.</p> : null}
      <ul className="adm-picks">
        {list.shown.map((player) => (
          <li key={player.id}>
            <button type="button" className="adm-open adm-row" onClick={() => onPick(player)}>
              <RoleChip role={player.roleLabel} />
              <span className="gd-teams"><strong>{player.name}</strong><small>{player.club}</small></span>
            </button>
          </li>
        ))}
      </ul>
      {list.more}
    </>
  );
}

/** Un calciatore: ruolo e stato per la giornata aperta. */
export function PlayerSheet({ player, mark, matchday, onRole, onMarked, onClose }: {
  player: ListPlayer;
  mark: CurrentMark | null;
  /** Giornata aperta; null = non si può segnare uno stato. */
  matchday: number | null;
  onRole: (player: ListPlayer, role: ListRole) => void;
  onMarked: () => Promise<void>;
  onClose: () => void;
}) {
  const initial = { status: (mark?.status ?? "available") as AvailabilityStatus, probability: mark?.probability == null ? "" : String(mark.probability), reason: mark?.reason ?? "" };
  const [draft, setDraft] = useState(initial);
  const { pending, run } = useSave();
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const probability = draft.probability === "" ? null : Number(draft.probability);
  const badProbability = probability !== null && !(probability >= 0 && probability <= 100);

  async function changeRole(role: ListRole) {
    if (role === player.roleLabel) return;
    if (!window.confirm(`Cambiare il ruolo di ${player.name} da ${player.roleLabel} a ${role}? Vale per tutte le leghe e resta anche al prossimo import.`)) return;
    await run(async () => {
      await request("/api/admin/listone", json({ registrationId: player.id, role }, "PATCH"));
      onRole(player, role);
      return `${player.name}: ruolo ${role}.`;
    });
  }

  async function saveStatus() {
    const ok = await run(async () => {
      await request("/api/admin/availability", json({
        action: "manual",
        playerId: player.playerId,
        status: draft.status,
        playProbability: probability === null ? null : Math.round(probability),
        reason: draft.reason.trim() || null,
      }));
      await onMarked();
      return `Stato di ${player.name} salvato.`;
    });
    if (ok) onClose();
  }

  return (
    <AdminSheet title={player.name} subtitle={`${player.club} · ${player.status === "active" ? "attivo" : "ceduto"}`} dirty={dirty} onClose={onClose}>
      {player.status !== "active" ? <p className="sa-muted">È ceduto: ruolo e stato non si cambiano. Rientra con un nuovo listone.</p> : (
        <>
          <h3 className="sa-cap">Ruolo{player.roleLocked ? " · corretto a mano" : ""}</h3>
          <div className="adm-chips" role="group" aria-label="Ruolo">
            {LIST_ROLES.map((role) => (
              <button key={role} type="button" aria-pressed={player.roleLabel === role} disabled={pending} onClick={() => void changeRole(role)}>{role}</button>
            ))}
          </div>
          {matchday === null ? <p className="sa-muted">Nessuna giornata aperta: lo stato non si può segnare.</p> : (
            <>
              <h3 className="sa-cap">Stato per la giornata {matchday}</h3>
              <div className="adm-grid" role="group" aria-label="Stato">
                {AVAILABILITY_STATES.map((state) => (
                  <button key={state.id} type="button" aria-pressed={draft.status === state.id} onClick={() => setDraft({ ...draft, status: state.id })}>{state.label}</button>
                ))}
              </div>
              <label className="adm-field"><span>Probabilità di giocare, % (facoltativa)</span><input inputMode="numeric" value={draft.probability} onChange={(event) => setDraft({ ...draft, probability: event.target.value.replace(/[^0-9]/g, "") })} /></label>
              <label className="adm-field"><span>Motivo (facoltativo)</span><textarea rows={3} value={draft.reason} onChange={(event) => setDraft({ ...draft, reason: event.target.value })} /></label>
              <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !dirty || badProbability} onClick={() => void saveStatus()}>Salva lo stato</button>
              <p className="db-note">{badProbability ? "La percentuale va da 0 a 100." : "Quello che metti a mano non viene cambiato dagli aggiornamenti automatici."}</p>
            </>
          )}
        </>
      )}
    </AdminSheet>
  );
}
