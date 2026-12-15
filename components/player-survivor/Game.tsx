"use client";

import { useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { ROLE_NAMES, slotsFor, type Outcome } from "@/lib/player-survivor/rules";
import type { PlayerScreen } from "@/lib/server/player-survivor/service";
import { pushToast } from "@/lib/toast";

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
const OUTCOME: Record<Outcome, string> = { pending: "in attesa", hit: "a segno", miss: "a vuoto" };

export function PlayerSurvivorGame({ initial }: { initial: PlayerScreen }) {
  const [screen, setScreen] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<Record<number, string>>(() => Object.fromEntries((initial.view?.me?.picks ?? []).map((pick) => [pick.slot, pick.playerId])));
  const [open, setOpen] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const view = screen.view;

  async function load(request: Promise<Response>) {
    setBusy(true);
    try {
      const response = await request;
      const data = await response.json() as PlayerScreen & { error?: string };
      if (!response.ok) throw new Error(data.error || "Operazione non riuscita.");
      setScreen(data);
      setChosen(Object.fromEntries((data.view?.me?.picks ?? []).map((pick) => [pick.slot, pick.playerId])));
      setOpen(null);
      return true;
    } catch (error) {
      pushToast("err", error instanceof Error ? error.message : "Operazione non riuscita.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const send = (body: Record<string, unknown>) => load(fetch("/api/player-survivor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tournamentId: view?.id, ...body }) }));

  if (!view) return <p className="card">Nessun torneo aperto in questo momento.</p>;
  const { turn, me } = view;
  const slots = slotsFor(Boolean(me?.fourth));
  const picking = Boolean(me?.alive && turn && !turn.closed && view.status === "open");
  const nameOf = (id: string) => view.pool.find((player) => player.id === id) ?? null;
  const taken = new Set(Object.values(chosen));
  const query = search.trim().toLowerCase();

  async function save() {
    const choices = slots.map((item) => ({ slot: item.slot, playerId: chosen[item.slot] }));
    if (await send({ action: "pick", choices })) pushToast("ok", "Scelta salvata.");
  }

  return (
    <div className="stack">
      {screen.tournaments.length > 1 ? (
        <select value={view.id} onChange={(event) => void load(fetch(`/api/player-survivor?torneo=${event.target.value}`))} aria-label="Torneo">
          {screen.tournaments.map((item) => <option key={item.id} value={item.id}>{item.name}{item.isTest ? " (prova)" : ""}</option>)}
        </select>
      ) : null}
      <section className="card stack">
        <h2>{view.name}</h2>
        <p>{view.alive} in gioco su {view.entrants}{turn ? ` · turno ${turn.number}, giornata ${turn.matchday}` : ""}</p>
        {view.status === "finished" ? <p className="banner">Torneo finito. {view.winners?.length ? `Ha vinto: ${view.winners.join(", ")}.` : ""}</p> : null}
        {view.status === "open" && turn ? (
          <p>{turn.closed ? "Scelte chiuse: si aspettano i risultati." : view.isTest ? "Torneo di prova: le scelte le chiude l'admin." : `Si sceglie entro ${WHEN.format(new Date(turn.deadline))}.`}</p>
        ) : null}
        {view.canEnter ? <button type="button" className="primary" disabled={busy} onClick={() => void send({ action: "enter" })}><BusyLabel pending={busy} idle="Entra nel torneo" busy="Entro…" /></button> : null}
        {me && !me.alive ? <p className="banner">{me.winner ? `Siete usciti tutti insieme al turno ${me.eliminatedTurn}: vinci a pari merito.` : `Sei fuori dal turno ${me.eliminatedTurn}.`}</p> : null}
      </section>

      {picking ? (
        <section className="card stack">
          <h2>La tua scelta</h2>
          {me?.fourth ? <p>Hai la <strong>quarta scelta</strong>: un centrocampista in più.</p> : null}
          {slots.map((item) => {
            const player = chosen[item.slot] ? nameOf(chosen[item.slot]) : null;
            const options = open === item.slot
              ? view.pool
                .filter((option) => option.role === item.role && (!taken.has(option.id) || chosen[item.slot] === option.id))
                .filter((option) => !query || `${option.name} ${option.club}`.toLowerCase().includes(query))
              : [];
            return (
              <div key={item.slot} className="stack">
                <button type="button" className="ghost ps-slot" aria-expanded={open === item.slot} onClick={() => { setOpen(open === item.slot ? null : item.slot); setSearch(""); }}>
                  <span>{ROLE_NAMES[item.role]}</span>
                  <strong>{player ? `${player.name} · ${player.club}` : "Scegli"}</strong>
                </button>
                {open === item.slot ? (
                  <div className="stack">
                    <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cerca nome o squadra" aria-label="Cerca" autoFocus />
                    <ul className="ps-list">
                      {options.length === 0 ? <li className="muted">Nessun calciatore trovato.</li> : null}
                      {options.map((option) => (
                          <li key={option.id}>
                            <button type="button" className="text-button" onClick={() => { setChosen({ ...chosen, [item.slot]: option.id }); setOpen(null); }}>
                              <strong>{option.name}</strong>
                              <small className="muted">{option.club}, {option.match}</small>
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            );
          })}
          <button type="button" className="primary" disabled={busy || slots.some((item) => !chosen[item.slot])} onClick={() => void save()}><BusyLabel pending={busy} idle="Salva la scelta" busy="Salvo…" /></button>
        </section>
      ) : null}

      {me && turn?.closed && me.picks.length > 0 ? (
        <section className="card stack">
          <h2>La tua scelta</h2>
          <ul className="ps-list">{me.picks.map((pick) => <li key={pick.slot}><strong>{pick.name}</strong> <small className="muted">{OUTCOME[pick.outcome]}</small></li>)}</ul>
        </section>
      ) : null}

      {view.board ? (
        <section className="card stack">
          <h2>Le scelte di tutti</h2>
          <ul className="ps-list">{view.board.map((row, index) => <li key={index}><strong>{row.name}</strong>{row.alive ? "" : " (fuori)"}<br /><small className="muted">{row.picks.join(", ") || "nessuna scelta"}</small></li>)}</ul>
        </section>
      ) : null}

      {me && me.history.length > 0 ? (
        <section className="card stack">
          <h2>Turni passati</h2>
          <ul className="ps-list">{me.history.map((item) => <li key={item.number}><strong>Turno {item.number}</strong><br /><small className="muted">{item.picks.map((pick) => `${pick.name} (${OUTCOME[pick.outcome]})`).join(", ") || "nessuna scelta"}</small></li>)}</ul>
        </section>
      ) : null}

      <section className="card stack">
        <h2>Regolamento</h2>
        <ul>
          <li>A ogni turno scegli un difensore, un centrocampista e un attaccante.</li>
          <li>Passi se almeno uno va a segno: un gol, un cartellino o un tiro in porta. All&apos;attaccante servono due tiri in porta (oppure un gol o un cartellino).</li>
          <li>Se vanno a segno tutti e tre, al turno dopo hai un secondo centrocampista. Vale per un turno.</li>
          <li>Un calciatore scelto non si può più scegliere, comunque sia andata.</li>
          <li>Se non gioca, o la sua partita è rinviata, la scelta è persa.</li>
          <li>Se non salvi la scelta in tempo sei fuori.</li>
          <li>I tiri murati da un avversario non contano come tiri in porta.</li>
        </ul>
      </section>
    </div>
  );
}
