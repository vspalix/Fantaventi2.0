"use client";

import { useEffect, useState } from "react";
import { useShown } from "@/components/ShowMore";
import { readableError } from "@/lib/feedback";
import type { LiveCenter } from "@/lib/server/live-center";

/**
 * Quello che la classifica di giornata non dice mentre si gioca: lo scontro diretto,
 * la classifica con i punti partita e gli eventi dei titolari.
 */
export function LiveDetails({ leagueId, gameweekId, ranked = true }: {
  leagueId: string;
  gameweekId: string;
  /** La lega ha una classifica: nell'eliminazione diretta no. */
  ranked?: boolean;
}) {
  const [live, setLive] = useState<LiveCenter | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const response = await fetch(`/api/leagues/${leagueId}/live`);
        const body = (await response.json()) as { live?: LiveCenter; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Diretta non disponibile.");
        if (!stop) {
          setLive(body.live ?? null);
          setError(null);
        }
      } catch (reason) {
        if (!stop) setError(readableError(reason, "Diretta non disponibile."));
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [leagueId]);

  const table = useShown(live?.table ?? [], 20);
  const events = useShown(live?.events ?? [], 50, "altri");

  if (error && !live) return <p className="banner">{error}</p>;
  if (!live || live.phase !== "live" || live.gameweekId !== gameweekId) return null;
  const headToHead = live.mode !== "sum";
  return (
    <>
      {live.opponent && live.mine ? (
        <article className="card live-duel">
          <h2>Scontro diretto</h2>
          <p className="scoreline">{live.opponent.goalsFor.toLocaleString("it-IT")} – {live.opponent.goalsAgainst.toLocaleString("it-IT")}</p>
          <p className="small muted">
            {live.mine.teamName} contro {live.opponent.teamName}: fantapunti {live.mine.total.toLocaleString("it-IT")} a {live.opponent.total.toLocaleString("it-IT")}.
          </p>
        </article>
      ) : null}
      {headToHead && ranked ? (
        <details className="card live-fold">
          <summary>{live.mode === "knockout" ? "Classifica della regular season" : "Classifica in diretta"}</summary>
          <ol className="live-table">
            {table.shown.map((row, index) => (
              <li key={`${row.teamName}-${index}`}><span>{index + 1}°</span><span>{row.teamName}</span><strong>{row.points.toLocaleString("it-IT")}</strong></li>
            ))}
          </ol>
          {table.more}
        </details>
      ) : null}
      <details className="card live-fold">
        <summary>Eventi della giornata</summary>
        {live.events.length === 0 ? <p className="small muted">Nessun gol, bonus o cartellino finora.</p> : (
          <ol className="event-feed">
            {events.shown.map((event, index) => (
              <li key={`${event.playerName}-${event.label}-${index}`}>{event.playerName} · {event.teamName} · {event.label}</li>
            ))}
          </ol>
        )}
        {events.more}
      </details>
    </>
  );
}
