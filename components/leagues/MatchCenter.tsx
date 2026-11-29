"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { useShown } from "@/components/ShowMore";
import { CompactLineup } from "@/components/lineups/CompactLineup";
import { compactFromCenter } from "@/lib/lineups/compact-sheet";
import type { LiveCenter } from "@/lib/server/live-center";
import { readableError } from "@/lib/feedback";

export function MatchCenter({ leagueId }: { leagueId: string }) {
  const [live, setLive] = useState<LiveCenter | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const response = await fetch(`/api/leagues/${leagueId}/live`);
        const body = (await response.json()) as { live?: LiveCenter; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Live non disponibile.");
        if (!stop) {
          setLive(body.live ?? null);
          setError(null);
        }
      } catch (reason) {
        if (!stop) setError(readableError(reason, "Live non disponibile."));
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [leagueId]);

  const maxBar = (live?.table ?? []).reduce((max, row) => Math.max(max, row.points), 1);
  const table = useShown(live?.table ?? [], 50);
  const events = useShown(live?.events ?? [], 50, "altri");

  // Finché la lettura non torna non si sa se c'è qualcosa da seguire.
  if (!live) {
    return error
      ? <p className="banner">{error}</p>
      : <p className="small muted" role="status">Carico la giornata…</p>;
  }

  return (
    <div className="stack">
      <section className="card stack">
        <header className="live-head">
          <div>
            <h2>Live</h2>
            <p className="small muted">
              {live.gameweekNumber ? `Giornata ${live.gameweekNumber}` : "Nessuna giornata aperta"}
              {live.phase === "countdown" ? " · in attesa del calcio d'inizio" : ""}
              {live.phase === "live" ? ` · aggiornato alle ${new Date(live.checkedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : ""}
            </p>
          </div>
          {live.mine ? <p className="live-total"><strong>{live.mine.total.toLocaleString("it-IT")}</strong><span>{live.mine.teamName}</span></p> : null}
        </header>
        {error ? <p className="banner">{error}</p> : null}
        {live.mine ? (
          <>
            {live.phase === "live" ? <p className="small muted">I voti arrivano a partita finita.</p> : null}
            {live.mine.office ? <p className="small muted">Formazione d&apos;ufficio: non salvata in tempo.</p> : null}
            <CompactLineup {...compactFromCenter(live.mine)} />
          </>
        ) : (
          <EmptyState title="Niente da seguire">
            Salva la formazione prima della deadline. Quando la giornata inizia, voti e bonus compaiono qui e la formazione resta bloccata.
          </EmptyState>
        )}
      </section>
      {live.opponent ? (
        <section className="card stack">
          <h2>Scontro diretto</h2>
          <p className="scoreline">{live.opponent.goalsFor} – {live.opponent.goalsAgainst}</p>
          <p>{live.mine?.teamName} contro {live.opponent.teamName}. Gol dalle soglie della lega, fantapunti {live.mine?.total.toLocaleString("it-IT")} a {live.opponent.total.toLocaleString("it-IT")}.</p>
        </section>
      ) : null}
      <section className="card stack">
        <h2>{live.mode === "head_to_head" ? "Classifica live" : live.mode === "knockout" ? "Coppa, fuori dalla classifica" : "Proiezione classifica"}</h2>
        {table.shown.map((row, index) => (
          <div className="bar-row" key={`${row.teamName}-${index}`}>
            <span>{row.teamName}</span>
            <span className="bar"><span style={{ width: `${Math.max(8, (row.points / maxBar) * 100)}%` }} /></span>
            <strong>{row.points.toLocaleString("it-IT")}</strong>
          </div>
        ))}
        {table.more}
      </section>
      <section className="card stack">
        <h2>Eventi dei titolari</h2>
        {live.events.length === 0 ? <p>Nessun gol, bonus o cartellino pubblicato finora.</p> : (
          <ol className="event-feed">
            {events.shown.map((event, index) => (
              <li key={`${event.playerName}-${event.label}-${index}`}>{event.playerName} · {event.teamName} · {event.label}</li>
            ))}
          </ol>
        )}
        {events.more}
      </section>
    </div>
  );
}
