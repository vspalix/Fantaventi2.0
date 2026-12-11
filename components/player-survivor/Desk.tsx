"use client";

import { useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import type { AdminDetail, AdminList } from "@/lib/server/player-survivor/service";
import { pushToast } from "@/lib/toast";

const STATUS = { draft: "Bozza", open: "Aperto", finished: "Concluso" } as const;
const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

type Chosen = AdminDetail["chosen"][number];

function ResultRow({ row, busy, onSave }: { row: Chosen; busy: boolean; onSave: (values: { goals: number; cards: number; shots: number }) => void }) {
  const [values, setValues] = useState({ goals: row.stat?.goals ?? 0, cards: row.stat?.cards ?? 0, shots: row.stat?.shots ?? 0 });
  const state = row.held && !row.stat ? "partita rinviata: scelta persa"
    : !row.stat ? "in attesa"
    : row.stat.manual ? "scritto a mano"
    : row.stat.found ? "letto" : "NON risulta nella partita: controlla";
  return (
    <li className="stack">
      <span><strong>{row.name}</strong> <small className="muted">{row.club} · scelto da {row.times} · {state}</small></span>
      <span className="ps-fix">
        {(["goals", "cards", "shots"] as const).map((key) => (
          <label key={key}>
            <small>{key === "goals" ? "Gol" : key === "cards" ? "Cartellini" : "Tiri in porta"}</small>
            <input type="number" min={0} max={30} inputMode="numeric" value={values[key]} onChange={(event) => setValues({ ...values, [key]: Number(event.target.value) })} />
          </label>
        ))}
        <button type="button" className="ghost" disabled={busy} onClick={() => onSave(values)}>Correggi</button>
      </span>
    </li>
  );
}

export function PlayerSurvivorDesk({ initial, initialDetail }: { initial: AdminList; initialDetail: AdminDetail | null }) {
  const [list, setList] = useState(initial.tournaments);
  const [detail, setDetail] = useState(initialDetail);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("Prova");
  const [start, setStart] = useState(14);
  const [isTest, setIsTest] = useState(true);

  async function call(label: string, request: () => Promise<Response>): Promise<{ ok: boolean; status: number; error?: string }> {
    setBusy(label);
    try {
      const response = await request();
      const data = await response.json() as Partial<AdminList> & { detail?: AdminDetail | null; note?: string; error?: string };
      if (!response.ok) return { ok: false, status: response.status, error: data.error || "Operazione non riuscita." };
      if (data.tournaments) setList(data.tournaments);
      if (data.detail !== undefined) setDetail(data.detail);
      if (data.note) pushToast("ok", data.note);
      return { ok: true, status: response.status };
    } catch {
      return { ok: false, status: 0, error: "Connessione non riuscita." };
    } finally {
      setBusy(null);
    }
  }

  const post = (body: Record<string, unknown>) => () => fetch("/api/admin/player-survivor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  async function run(label: string, body: Record<string, unknown>) {
    const result = await call(label, post(body));
    if (result.ok) return;
    // Calciatori non risultati nella partita: si calcola solo con una conferma.
    if (result.status === 412 && window.confirm(result.error)) {
      await run(label, { ...body, force: true });
      return;
    }
    if (result.status !== 412) pushToast("err", result.error ?? "Operazione non riuscita.");
  }

  const button = (label: string, body: Record<string, unknown>, className = "ghost") => (
    <button type="button" className={className} disabled={busy !== null} onClick={() => void run(label, body)}><BusyLabel pending={busy === label} idle={label} busy="Attendi…" /></button>
  );
  const turn = detail?.turn;

  return (
    <div className="stack">
      {detail ? (
        <section className="card stack">
          <h2>{detail.name}{detail.isTest ? " (prova)" : ""}</h2>
          <p>{STATUS[detail.status]}{turn ? ` · turno ${turn.number}, giornata ${turn.matchday} · ${turn.settled ? "calcolato" : turn.closed ? "scelte chiuse" : detail.isTest ? "scelte aperte" : `scelte fino a ${WHEN.format(new Date(turn.deadline))}`}` : ""}</p>
          <div className="user-actions">
            {detail.status === "draft" ? button("Apri il torneo", { action: "open", id: detail.id }, "primary") : null}
            {detail.status === "open" && turn && !turn.closed ? button("Chiudi le scelte", { action: "lock", id: detail.id }, "primary") : null}
            {detail.status === "open" && turn?.closed ? button("Leggi i tiri", { action: "read", id: detail.id }, "primary") : null}
            {detail.status === "open" && turn?.closed ? button("Rileggi tutto", { action: "read", id: detail.id, again: true }) : null}
            {detail.status === "open" && turn?.closed ? button("Calcola il turno", { action: "settle", id: detail.id }) : null}
            {detail.isTest || detail.status === "draft" ? (
              <button type="button" className="danger" disabled={busy !== null} onClick={() => { if (window.confirm("Cancellare il torneo con tutte le scelte?")) void run("Cancella", { action: "delete", id: detail.id }); }}>Cancella</button>
            ) : null}
          </div>
          {detail.status === "open" ? <p className="small muted">Pagina dei giocatori: <a href={`/player-survivor?torneo=${detail.id}`}>/player-survivor</a></p> : null}
        </section>
      ) : null}

      {detail && detail.chosen.length > 0 ? (
        <section className="card stack">
          <h2>Calciatori scelti</h2>
          <ul className="ps-list">
            {detail.chosen.map((row) => (
              <ResultRow key={`${turn?.number}-${row.playerId}-${JSON.stringify(row.stat)}`} row={row} busy={busy !== null || !turn?.closed || turn.settled}
                onSave={(values) => void run("Correggi", { action: "correct", id: detail.id, playerId: row.playerId, ...values })} />
            ))}
          </ul>
        </section>
      ) : null}

      {detail ? (
        <section className="card stack">
          <h2>Giocatori ({detail.entries.length})</h2>
          <ul className="ps-list">{detail.entries.map((entry, index) => <li key={index}><strong>{entry.name}</strong> <small className="muted">{entry.alive ? `in gioco, ${entry.picked} scelte` : `fuori al turno ${entry.eliminatedTurn}`}</small></li>)}</ul>
        </section>
      ) : null}

      <section className="card stack">
        <h2>Tornei</h2>
        {list.map((item) => (
          <button key={item.id} type="button" className="ghost" disabled={busy !== null} onClick={() => void call("Apri scheda", () => fetch(`/api/admin/player-survivor?id=${item.id}`))}>
            {item.name}{item.isTest ? " (prova)" : ""} · {STATUS[item.status]}
          </button>
        ))}
        <h2>Nuovo torneo</h2>
        <label>Nome<input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} /></label>
        <label>Parte dalla giornata<input type="number" min={1} max={38} value={start} onChange={(event) => setStart(Number(event.target.value))} /></label>
        <label className="ps-check"><input type="checkbox" checked={isTest} onChange={(event) => setIsTest(event.target.checked)} /> Di prova (lo vedi solo tu, anche su giornate passate)</label>
        {button("Crea il torneo", { action: "create", name, startMatchday: start, isTest }, "primary")}
      </section>
    </div>
  );
}
