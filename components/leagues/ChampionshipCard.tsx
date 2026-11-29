"use client";

import { useEffect, useState } from "react";
import { readableError } from "@/lib/feedback";
import { awaitsStart } from "@/lib/league-rules";
import type { ChampionshipState } from "@/lib/server/league-start";
import type { LeagueDetail } from "@/lib/types";

/**
 * Il via al campionato a scontri diretti. L'admin lo dà quando ci sono tutti: nasce il calendario
 * e le iscrizioni si chiudono. Gli altri vedono a che punto è.
 */
export function ChampionshipCard({ league, onChanged }: { league: LeagueDetail; onChanged: () => Promise<void> }) {
  const [state, setState] = useState<ChampionshipState | null>(null);
  const [asking, setAsking] = useState<"start" | "reopen" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = awaitsStart(league.rules);
  const started = league.rules.h2h.started;
  const manager = league.isManager;
  const teams = league.participants.length;

  useEffect(() => {
    if (!manager) return;
    let cancelled = false;
    void fetch(`/api/leagues/${league.id}/start`)
      .then(async (response) => {
        const body = await response.json() as ChampionshipState & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Campionato non disponibile.");
        if (!cancelled) setState(body);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(readableError(reason, "Campionato non disponibile."));
      });
    return () => {
      cancelled = true;
    };
  }, [league.id, manager, teams, started?.matchday]);

  // Chi non amministra una lega che giocava già prima del «via» non ha niente da sapere.
  if (!manager && !pending && !started) return null;

  async function send(action: "start" | "reopen") {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/leagues/${league.id}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Operazione non riuscita.");
      await onChanged();
    } catch (reason) {
      setError(readableError(reason, "Operazione non riuscita."));
    } finally {
      setAsking(null);
      setBusy(false);
    }
  }

  const next = state?.nextMatchday ?? null;
  const squads = (count: number) => (count === 1 ? "1 squadra" : `${count} squadre`);

  return (
    <>
    <section className="card stack champ-card">
      {started ? (
        <>
          <h2>Campionato avviato</h2>
          <p>Si gioca dalla giornata {started.matchday} con {squads(started.teams.length)}. Le iscrizioni sono chiuse.</p>
          {manager && state?.canReopen ? (
            <button className="ghost" type="button" disabled={busy} onClick={() => setAsking("reopen")}>Riapri le iscrizioni</button>
          ) : null}
        </>
      ) : (
        <>
          <h2>{pending ? "Campionato da avviare" : "Iscrizioni aperte"}</h2>
          {manager ? (
            <>
              <p>
                {pending
                  ? `Per ora ${teams === 1 ? "c'è 1 squadra" : `ci sono ${teams} squadre`}. Invita tutti, poi dai il via: nasce il calendario e non entra più nessuno.`
                  : "Puoi chiudere le iscrizioni e fissare il calendario. I risultati già giocati restano."}
              </p>
              {teams < 2 ? <p className="small muted">Servono almeno due squadre.</p> : null}
              {state && next === null ? <p className="small muted">Non ci sono più giornate da giocare.</p> : null}
              <button className="primary" type="button" disabled={busy || teams < 2 || next === null} onClick={() => setAsking("start")}>
                Avvia il campionato
              </button>
            </>
          ) : (
            <p>Il campionato non è ancora partito: l&apos;admin di lega dà il via quando ci siete tutti. Fino ad allora non si assegnano punti.</p>
          )}
        </>
      )}
      {error ? <p className="banner">{error}</p> : null}
    </section>
      {/* Fuori dal riquadro: dentro, la finestra resterebbe chiusa nei suoi bordi. */}
      {asking ? (
        <div className="modal-backdrop confirm-backdrop" role="presentation">
          <div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="champ-confirm-title">
            <h2 id="champ-confirm-title">{asking === "start" ? "Avviare il campionato?" : "Riaprire le iscrizioni?"}</h2>
            {asking === "start" ? (
              <>
                <p>Si parte dalla giornata {next} con {squads(teams)}. Dopo non potrà più entrare nessuno.</p>
                {teams % 2 === 1 ? <p className="small muted">Le squadre sono dispari: a turno una sfida la media della giornata.</p> : null}
              </>
            ) : (
              <p>Il calendario viene annullato: potranno entrare altre squadre e dovrai dare di nuovo il via.</p>
            )}
            <button className="primary" type="button" disabled={busy} onClick={() => void send(asking)}>
              {busy ? "Un momento…" : asking === "start" ? "Sì, avvia" : "Sì, riapri"}
            </button>
            <button className="ghost" type="button" disabled={busy} onClick={() => setAsking(null)}>Annulla</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
