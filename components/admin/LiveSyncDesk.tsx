"use client";

import { useEffect, useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import type { LiveDiagnostics } from "@/lib/server/live-diagnostics";

const when = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

function stamp(value: string | null) {
  if (!value) return "Mai";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : when.format(date);
}

/** Quando sono arrivati calendario e voti, e il pulsante per aggiornarli subito. */
export function LiveSyncDesk({ onDone }: { onDone?: () => void }) {
  const [status, setStatus] = useState<LiveDiagnostics | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const flight = useRef(false);

  async function load() {
    const response = await fetch("/api/admin/live-status");
    const body = (await response.json()) as LiveDiagnostics & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Stato degli aggiornamenti non disponibile.");
    setStatus(body);
  }

  const failed = (reason: unknown, fallback: string) => setMessage({ tone: "bad", text: reason instanceof Error ? reason.message : fallback });

  useEffect(() => {
    void load().catch((reason: unknown) => failed(reason, "Stato degli aggiornamenti non disponibile."));
  }, []);

  async function force() {
    if (flight.current) return;
    if (!window.confirm("Aggiornare adesso calendario e voti ufficiali? Una giornata completa viene anche calcolata. Le leghe di prova restano fuori.")) return;
    flight.current = true;
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/live-status", { method: "POST" });
      const body = (await response.json()) as {
        error?: string;
        gameweekNumber?: number | null;
        calendarError?: string | null;
        votes?: { errors: { message: string }[] };
        score?: { reason?: string } | null;
      };
      if (!response.ok) throw new Error(body.error ?? "Aggiornamento non riuscito.");
      const problems = [body.calendarError, ...(body.votes?.errors ?? []).map((item) => item.message)].filter(Boolean);
      setMessage(problems.length > 0
        ? { tone: "bad", text: problems.join(" ") }
        : { tone: "ok", text: body.score?.reason ?? "Calendario e voti aggiornati." });
      onDone?.();
      await load();
    } catch (reason) {
      failed(reason, "Aggiornamento non riuscito.");
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  const problem = status?.calendar.error || status?.votes.error;
  return (
    <section className="sa-card db-panel" aria-label="Aggiornamento di calendario e voti">
      <header><h2 className="sa-cap">Aggiornamento</h2></header>
      {status ? (
        <dl className="db-facts">
          <div><dt>Calendario</dt><dd>{stamp(status.calendar.at)}</dd></div>
          <div>
            <dt>Voti ufficiali</dt>
            <dd>{status.votes.at ? `${stamp(status.votes.at)} · G${status.votes.gameweekNumber ?? "—"} · ultimo caricamento ${status.votes.imported} voti` : "Mai"}</dd>
          </div>
        </dl>
      ) : message ? null : <p className="db-note">Lettura dello stato in corso.</p>}
      {problem ? <p className="gd-message" data-tone="bad">{problem}</p> : null}
      {message ? <p className="gd-message" data-tone={message.tone} role={message.tone === "bad" ? "alert" : "status"}>{message.text}</p> : null}
      <button className="sa-btn sa-btn-line" type="button" disabled={pending} aria-busy={pending} onClick={() => void force()}>
        <BusyLabel pending={pending} idle="Aggiorna adesso" busy="Aggiorno…" />
      </button>
    </section>
  );
}
