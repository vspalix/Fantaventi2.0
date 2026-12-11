"use client";

import { AvailabilityBadge } from "@/components/lineups/AvailabilityBadge";
import { WheelPicker } from "@/components/lineups/WheelPicker";
import { BENCH_ROLES } from "@/components/leagues/hub-helpers";
import type { LineupEditor } from "@/components/leagues/useLineupEditor";
import { PlayerFormLine } from "@/components/players/PlayerFormLine";
import { TeamBadge } from "@/components/TeamBadge";
import type { PlayerFormData } from "@/lib/player-form";
import { ROLE_LABEL } from "@/lib/types";

/** Le finestre della formazione: capitano e vice, sostituzione di un titolare, scelta di un calciatore. */
export function LineupModals({
  editor,
  canEdit,
  pending,
  weekForm,
}: {
  editor: LineupEditor;
  canEdit: boolean;
  pending: boolean;
  weekForm: PlayerFormData | null;
}) {
  const {
    benchIds,
    pickerRole,
    setPickerRole,
    setReplacingId,
    captainId,
    viceId,
    armOpen,
    setArmOpen,
    picks,
    place,
    replaceStarter,
    mark,
    fielded,
    pickerPlayers,
    replacing,
    replacementPlayers,
  } = editor;
  return (
    <>
      {armOpen && canEdit ? (
        <WheelPicker
          title={armOpen === "captain" ? "Capitano" : "Vice"}
          items={[...fielded]
            .filter((player) => armOpen === "captain" || player.id !== captainId)
            .sort((left, right) => BENCH_ROLES.indexOf(left.role) - BENCH_ROLES.indexOf(right.role))
            .map((player) => ({ id: player.id, label: player.fullName, role: player.role, detail: player.clubShort }))}
          selectedId={armOpen === "captain" ? captainId : viceId}
          onClose={() => setArmOpen(null)}
          onConfirm={(playerId) => {
            mark(playerId, armOpen);
            setArmOpen(null);
          }}
        />
      ) : null}
      {replacing ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setReplacingId(null)}>
          <div className="modal" role="dialog" aria-label={`Sostituisci ${replacing.fullName}`} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>Sostituisci {replacing.fullName}</h2>
              <button className="ghost" type="button" onClick={() => setReplacingId(null)}>Chiudi</button>
            </div>
            <p className="small muted">
              {ROLE_LABEL[replacing.role]} non in campo. Chi entra e chi esce si scambiano di posto.
            </p>
            {replacementPlayers.length === 0 ? <p>Nessun calciatore libero in questo ruolo.</p> : (
              <div className="stack">
                {replacementPlayers.map((player) => (
                  <button
                    className="bench-player"
                    key={player.id}
                    type="button"
                    data-busy={picks.busyId === player.id}
                    disabled={pending || (picks.locked && picks.busyId !== player.id)}
                    aria-busy={picks.busyId === player.id}
                    onClick={() => replaceStarter(player)}
                  >
                    <strong>{player.fullName}<AvailabilityBadge player={player} /></strong>
                    <span>
                      {picks.busyId === player.id ? "Sostituisco..." : <><TeamBadge teamName={player.clubShort} /> {player.clubShort}</>}
                      {picks.busyId === player.id ? "" : benchIds.includes(player.id) ? " · in panchina" : ""}
                    </span>
                    <PlayerFormLine player={player} form={weekForm} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
      {pickerRole ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setPickerRole(null)}>
          <div className="modal" role="dialog" aria-label={ROLE_LABEL[pickerRole]} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>{ROLE_LABEL[pickerRole]}</h2>
              <button className="ghost" type="button" onClick={() => setPickerRole(null)}>Chiudi</button>
            </div>
            <p className="small muted">Scegli chi schierare in questo posto del modulo.</p>
            {pickerPlayers.length === 0 ? <p>Nessun calciatore libero in questo ruolo.</p> : (
              <div className="stack">
                {pickerPlayers.map((player) => (
                  <button
                    className="bench-player"
                    key={player.id}
                    type="button"
                    data-busy={picks.busyId === player.id}
                    disabled={pending || (picks.locked && picks.busyId !== player.id)}
                    aria-busy={picks.busyId === player.id}
                    onClick={() => place(player)}
                  >
                    <strong>{player.fullName}<AvailabilityBadge player={player} /></strong>
                    <span>
                      {picks.busyId === player.id ? "Schiero..." : <><TeamBadge teamName={player.clubShort} /> {player.clubShort}</>}
                      {picks.busyId === player.id ? "" : benchIds.includes(player.id) ? " · in panchina" : ""}
                    </span>
                    <PlayerFormLine player={player} form={weekForm} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
