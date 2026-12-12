"use client";

import Link from "next/link";
import { BusyLabel } from "@/components/BusyLabel";
import { EmptyState } from "@/components/EmptyState";
import { Pitch } from "@/components/leagues/Pitch";
import { PlayedLineup } from "@/components/leagues/PlayedLineup";
import { BENCH_ROLES, ROLE_LETTER } from "@/components/leagues/hub-helpers";
import type { LineupEditor } from "@/components/leagues/useLineupEditor";
import { AvailabilityBadge } from "@/components/lineups/AvailabilityBadge";
import { BenchOrder } from "@/components/lineups/BenchOrder";
import { TeamBadge } from "@/components/TeamBadge";
import { FORMATIONS, type FormationId } from "@/lib/formations";
import { pushToast } from "@/lib/toast";
import { ROLE_LABEL } from "@/lib/types";
import type { LeagueHubData } from "@/lib/types";

/** La scheda «Formazione»: campo, capitano e vice, panchina e barra di salvataggio. */
export function LineupTab({
  hub,
  editor,
  selected,
  selectedStarted,
  canEdit,
  countdownOpen,
  next,
  pending,
  allowTestFill,
}: {
  hub: LeagueHubData;
  editor: LineupEditor;
  selected: LeagueHubData["gameweeks"][number] | null;
  selectedStarted: boolean;
  canEdit: boolean;
  countdownOpen: boolean;
  next: LeagueHubData["gameweeks"][number] | null;
  pending: boolean;
  allowTestFill: boolean;
}) {
  const {
    playerIds,
    formationId,
    captainId,
    viceId,
    setPickerRole,
    setReplacingId,
    setArmOpen,
    shownAsSaved,
    picks,
    closedNote,
    chooseFormation,
    addToBench,
    moveBench,
    completeLineup,
    clearPitch,
    fileTestLineup,
    saveLineup,
    shapeIssue,
    formation,
    bench,
    fielded,
    available,
    lineupBody,
    unsavedNote,
    saveBlocked,
    saveReason,
  } = editor;
  return (
    <section className="stack">
      {selected && selectedStarted ? (
        <p className="lock-badge">Formazione bloccata - Giornata in corso</p>
      ) : null}
      {closedNote ? <p className="banner" role="status">{closedNote}</p> : null}
      {unsavedNote && !(saveBlocked && fielded.length === 0) ? (
        <p className="lineup-status" role="status">
          {unsavedNote}
        </p>
      ) : null}
      {selected && !canEdit && !selectedStarted ? (
        <p className="banner">
          {hub.liveSheet
            ? `Giornata ${selected.number} in corso. Il fantavoto è voto + bonus + malus. I voti arrivano a partita finita.`
            : hub.home.phase === "live" || (hub.home.phase === "countdown" && !countdownOpen)
              ? `Giornata ${hub.home.gameweekNumber ?? selected.number} in corso. La formazione si consulta. Il countdown della prossima parte a giornata finita.`
              : hub.home.phase === "countdown" && next
                ? `Questa giornata si consulta. La giornata ${next.number} è quella del countdown: lì si modifica la formazione.`
                : "Questa giornata è chiusa. La formazione resta in consultazione."}
        </p>
      ) : null}

      {hub.lineupOrigin === "office" && !closedNote ? (
        <p className="banner" role="status">Non hai salvato la formazione: vale quella d'ufficio, cioè l'ultima salvata adattata alla rosa di questa giornata.</p>
      ) : null}
      {hub.liveSheet ? <PlayedLineup sheet={hub.liveSheet} /> : null}
      {hub.liveSheet ? null : (
        <section className="roster-main lineup-panel" data-pending={pending || picks.locked}>
          {canEdit && saveBlocked && hub.roster.length > 0 ? (
            <p className="lineup-todo">Per salvare: {saveReason}.</p>
          ) : null}
          {hub.roster.length === 0 ? (
            <EmptyState title="Prima crea la rosa" action={<Link className="primary" href="/rosa?componi=1">Crea la tua rosa</Link>}>
              La formazione si sceglie tra i tuoi 20 calciatori, uno per club.
            </EmptyState>
          ) : (
            <div className="lineup-field">
              {canEdit ? (
                <div className="lineup-tools">
                  <label className="module-pick">
                    <span>Modulo</span>
                    <select
                      aria-label="Modulo"
                      value={formationId}
                      disabled={pending || picks.locked}
                      onChange={(event) => chooseFormation(event.target.value as FormationId)}
                    >
                      {FORMATIONS.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
                    </select>
                  </label>
                  <div className="lineup-quick">
                    {saveBlocked ? (
                      <button className="ghost" type="button" disabled={pending || picks.locked} aria-busy={picks.busyId === "complete"} onClick={completeLineup}>
                        {fielded.length === 0 ? "Schiera per me" : "Completa per me"}
                      </button>
                    ) : null}
                    {fielded.length > 0 ? (
                      <button
                        className="text-button"
                        type="button"
                        disabled={pending || picks.locked}
                        aria-busy={picks.busyId === "clear"}
                        onClick={clearPitch}
                      >
                        Svuota campo
                      </button>
                    ) : null}
                  </div>
                  <p className="small muted">Tocca un giocatore per cambiarlo</p>
                </div>
              ) : null}
              <Pitch
                formation={formation}
                players={hub.roster}
                playerIds={playerIds}
                captainId={captainId}
                viceId={viceId}
                editable={canEdit && !pending && !picks.locked}
                onReplace={setReplacingId}
                onPickRole={setPickerRole}
              />
              {shapeIssue ? <p className="small">{shapeIssue}</p> : null}
            </div>
          )}
          {fielded.length > 0 ? (
            <div className="arm-box lineup-card">
              <div className="lineup-card-head">
                <h2>Capitano e vice</h2>
              </div>
              {([["captain", "Capitano", captainId], ["vice", "Vice", viceId]] as const).map(([kind, label, chosenId]) => {
                const chosen = fielded.find((player) => player.id === chosenId) ?? null;
                const blocked = !canEdit || pending || picks.locked || (kind === "vice" && fielded.length < 2);
                return (
                  <button
                    key={kind}
                    className="arm-pick"
                    type="button"
                    disabled={blocked}
                    data-empty={!chosen}
                    onClick={() => setArmOpen(kind)}
                  >
                    <em className="arm-mark">{kind === "captain" ? "C" : "V"}</em>
                    <span className="arm-label">{label}</span>
                    <strong>{chosen ? chosen.fullName : canEdit ? "Scegli" : "Nessuno"}</strong>
                    {canEdit ? <span className="arm-chevron" aria-hidden="true">›</span> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
          {hub.roster.length === 0 ? null : <div className="lineup-card">
          <div className="lineup-card-head">
            <h2>Panchina</h2>
            <span>{bench.length}</span>
          </div>
          {canEdit && bench.length > 0 ? <p className="small muted">Entrano in quest'ordine. Trascina la maniglia ⋮⋮ per spostarli.</p> : null}
          {bench.length === 0 ? <p className="small">Nessuno in panchina.</p> : (
            <BenchOrder
              players={bench}
              editable={canEdit && !pending && !picks.locked}
              onMove={moveBench}
            />
          )}
          {canEdit && available.length > 0 ? BENCH_ROLES.map((role) => {
            const players = available.filter((player) => player.role === role);
            if (players.length === 0) return null;
            return (
              <div key={`avail-${role}`} className="bench-add">
                <p className="bench-add-head"><span className="role-chip" data-role={role}>{ROLE_LETTER[role]}</span>Da aggiungere · {ROLE_LABEL[role]}</p>
                <div className="side-list">
                  {players.map((player) => (
                    <button
                      className="side-row"
                      key={player.id}
                      type="button"
                      disabled={pending || picks.locked}
                      onClick={() => addToBench(player)}
                    >
                      <strong>{player.fullName}<AvailabilityBadge player={player} /></strong>
                      <span className="small muted"><TeamBadge teamName={player.clubShort} /> {player.clubShort}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }) : null}
          </div>}
        </section>
      )}
      {canEdit && !hub.liveSheet && hub.roster.length > 0 ? (
        <div className="thumb-bar lineup-bar">
          <span
            className="save-lineup"
            data-blocked={saveBlocked}
            onClick={() => {
              if (!pending && saveBlocked) pushToast("err", `Non posso salvare perché ${saveReason}.`);
            }}
          >
            <button className="primary" type="button" disabled={pending || picks.locked || saveBlocked} aria-busy={pending} onClick={saveLineup}>
              <BusyLabel pending={pending} idle={shownAsSaved === lineupBody ? "✓ Salvata" : "Salva formazione"} busy="Salvataggio..." />
            </button>
          </span>
          {allowTestFill ? (
            <button className="ghost" type="button" disabled={pending || picks.locked || hub.roster.length === 0} onClick={() => void fileTestLineup()}>
              Schiera di test
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
