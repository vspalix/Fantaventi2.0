"use client";

import { useState } from "react";
import { requestErrorText } from "@/lib/request-error";
import { pushToast } from "@/lib/toast";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import type { AdminAmbassador, AmbassadorAdminView } from "@/lib/server/survivor/ambassador";

const GAMES: Competition[] = ["serie-a", "premier"];

export function AmbassadorDesk({ initial, initialGame = "serie-a" }: { initial: AmbassadorAdminView; initialGame?: Competition }) {
  const [view, setView] = useState(initial);
  const [game, setGame] = useState<Competition>(initialGame);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/ambassador", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as AmbassadorAdminView & { error?: string };
      if (!response.ok) throw new Error(data.error || "Operazione non riuscita.");
      setView(data);
    } catch (error) {
      pushToast("err", requestErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  const label = (item: AdminAmbassador) => `${item.tournament}${item.isTest ? " (prova)" : ""}`;
  const shown = view.approved.filter((item) => item.competition === game);
  // Il nome del torneo serve solo se ce n'è più di uno.
  const manyTournaments = new Set(shown.map((item) => item.tournament)).size > 1;

  return (
    <>
      <div className="amb-games" role="group" aria-label="Gioco">
        {GAMES.map((item) => (
          <button key={item} type="button" className={`sa-btn ${item === game ? "sa-btn-gold" : "sa-btn-dark"}`} aria-pressed={item === game} onClick={() => setGame(item)}>
            {COMPETITIONS[item].name}
          </button>
        ))}
      </div>

      {shown.length === 0 ? <p className="sa-muted">Nessun Ambassador per ora.</p> : null}
      {shown.map((item) => (
        <section key={item.id} className="sa-card amb-card" aria-label={item.name}>
          <div className="amb-row">
            <button type="button" className="amb-name" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
              <strong>{item.name}</strong>
              {manyTournaments ? <small>{label(item)}</small> : null}
            </button>
            <button
              type="button"
              className="amb-flag"
              data-paid={item.paid}
              aria-pressed={item.paid}
              disabled={busy}
              onClick={() => void send({ action: "paid", id: item.id, paid: !item.paid })}
            >
              {item.paid ? "Pagato" : "Da pagare"}
            </button>
            <button type="button" className="amb-count" aria-expanded={open === item.id} aria-label={`${item.people.length} persone portate da ${item.name}`} onClick={() => setOpen(open === item.id ? null : item.id)}>
              {item.people.length} <span aria-hidden="true">{open === item.id ? "▾" : "▸"}</span>
            </button>
          </div>
          {open === item.id ? (
            item.people.length === 0 ? <p className="sa-muted">Non ha ancora portato nessuno.</p> : (
              <ul className="amb-people">
                {item.people.map((person, index) => (
                  <li key={index} data-paid={person.paid}>
                    <span>{person.name}</span>
                    <em>{person.paid ? "Ha pagato" : "Non ha pagato"}</em>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </section>
      ))}

      {view.pending.length > 0 ? (
        <>
          <h2 className="sa-cap">Da approvare · {view.pending.length}</h2>
          {view.pending.map((item) => (
            <section key={item.id} className="sa-card amb-card" aria-label={`Richiesta di ${item.name}`}>
              <div className="amb-name">
                <strong>{item.name}</strong>
                <small>{COMPETITIONS[item.competition].name} · {label(item)}</small>
              </div>
              <div className="amb-actions">
                <button type="button" className="sa-btn sa-btn-gold" disabled={busy} onClick={() => void send({ action: "approve", id: item.id })}>Approva</button>
                <button type="button" className="sa-btn sa-btn-line" disabled={busy} onClick={() => { if (window.confirm(`Rifiutare la richiesta di ${item.name}?`)) void send({ action: "reject", id: item.id }); }}>Rifiuta</button>
              </div>
            </section>
          ))}
        </>
      ) : null}
    </>
  );
}
