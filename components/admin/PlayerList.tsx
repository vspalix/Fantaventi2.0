"use client";

import { useState } from "react";
import { RoleChip } from "@/components/admin/PlayerSheet";
import { useShown } from "@/components/ShowMore";
import {
  availabilityState,
  filterPlayers,
  LIST_ROLES,
  type CurrentMark,
  type ListFilter,
  type Listone,
  type ListPlayer,
  type ListStatus,
} from "@/lib/admin-players";

export function PlayerList({ listone, marks, onPick }: { listone: Listone; marks: ReadonlyMap<string, CurrentMark>; onPick: (player: ListPlayer) => void }) {
  const [filter, setFilter] = useState<ListFilter>({ query: "", role: "", club: "", status: "active" });
  const set = (patch: Partial<ListFilter>) => setFilter((current) => ({ ...current, ...patch }));
  const found = filterPlayers(listone.players, filter);
  const list = useShown(found, 40);
  const locked = listone.players.filter((player) => player.roleLocked).length;
  const tiles: { id: ListStatus; value: number; label: string }[] = [
    { id: "active", value: listone.summary.active, label: "Attivi" },
    { id: "released", value: listone.summary.released, label: "Ceduti" },
    { id: "locked", value: locked, label: "Ruoli corretti" },
  ];

  return (
    <>
      <input
        className="adl-search"
        type="search"
        value={filter.query}
        onChange={(event) => set({ query: event.target.value })}
        placeholder="Cerca calciatore o squadra"
        aria-label="Cerca calciatore o squadra"
        autoComplete="off"
      />
      <div className="adm-chips" role="group" aria-label="Ruolo">
        <button type="button" aria-pressed={filter.role === ""} onClick={() => set({ role: "" })}>Tutti</button>
        {LIST_ROLES.map((role) => (
          <button key={role} type="button" aria-pressed={filter.role === role} onClick={() => set({ role: filter.role === role ? "" : role })}>{role}</button>
        ))}
      </div>
      <label className="gd-select">
        <span>Squadra</span>
        <select value={filter.club} onChange={(event) => set({ club: event.target.value })}>
          <option value="">Tutte</option>
          {listone.clubs.map((club) => <option key={club} value={club}>{club}</option>)}
        </select>
      </label>
      <ul className="db-tiles">
        {tiles.map((tile) => (
          <li key={tile.id} data-on={filter.status === tile.id}>
            <button type="button" aria-pressed={filter.status === tile.id} onClick={() => set({ status: tile.id })}>
              <b>{tile.value}</b>
              <small>{tile.label}</small>
            </button>
          </li>
        ))}
      </ul>
      <section className="sa-card db-panel" aria-label="Calciatori">
        {found.length === 0 ? <p className="sa-muted gd-empty">Nessun calciatore con questa ricerca.</p> : (
          <ul className="gd-list">
            {list.shown.map((player) => {
              const mark = marks.get(player.playerId);
              const state = mark && mark.status !== "available" ? availabilityState(mark.status) : null;
              return (
                <li key={player.id}>
                  <button type="button" className="adl-row" aria-haspopup="dialog" onClick={() => onPick(player)}>
                    <RoleChip role={player.roleLabel} />
                    <span className="gd-teams">
                      <strong>{player.name}</strong>
                      <small>{player.club}{player.status === "released" ? " · ceduto" : ""}{player.roleLocked ? " · ruolo corretto" : ""}</small>
                    </span>
                    {state ? <span className="adl-pill" data-tone={state.tone}>{state.label}</span> : null}
                    <span className="sa-chevron" aria-hidden="true">›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {list.more}
      </section>
    </>
  );
}
