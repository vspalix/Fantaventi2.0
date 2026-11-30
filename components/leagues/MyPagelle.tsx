"use client";

import { useEffect, useState } from "react";
import { InfoTip } from "@/components/InfoTip";
import { CompactLineup, compactFromAudit } from "@/components/lineups/CompactLineup";
import type { ScoreAudit } from "@/lib/engine/score-audit";
import { recall, remember } from "@/lib/client-memory";
import { readableError } from "@/lib/feedback";
import { formatNumber } from "@/lib/format-points";

export function MyPagelle({
  leagueId,
  weeks,
  teamName,
  fantasyTeamId,
}: {
  leagueId: string;
  /** Le giornate già calcolate della lega, dalla più vecchia. */
  weeks: { id: string; number: number }[];
  teamName: string;
  fantasyTeamId: string;
}) {
  /** Senza una scelta si vede l'ultima calcolata. */
  const [chosen, setChosen] = useState<string | null>(null);
  const index = Math.max(0, chosen ? weeks.findIndex((week) => week.id === chosen) : weeks.length - 1);
  const week = weeks[index] ?? null;
  const address = week ? `/api/leagues/${leagueId}/matchday?gameweekId=${week.id}&fantasyTeamId=${fantasyTeamId}` : "";
  /** I voti sono legati all'indirizzo da cui arrivano: cambiando giornata non restano quelli di prima. */
  const [loaded, setLoaded] = useState<{ address: string; audit: ScoreAudit } | null>(null);
  const [failed, setFailed] = useState<{ address: string; text: string } | null>(null);
  // Se i voti si sono già visti restano a video, intanto arrivano quelli aggiornati.
  const audit = loaded?.address === address ? loaded.audit : address ? recall<ScoreAudit>(address) : null;
  const error = failed?.address === address ? failed.text : null;

  useEffect(() => {
    if (!address || !fantasyTeamId) return;
    let cancel = false;
    setFailed(null);
    void (async () => {
      try {
        const response = await fetch(address);
        const body = await response.json() as ScoreAudit & { error?: string };
        if (cancel) return;
        // Capita a chi è entrato dopo: quella giornata non ha una sua formazione.
        if (response.status === 404) {
          setFailed({ address, text: "Per questa giornata non c'è una tua formazione." });
          return;
        }
        if (!response.ok) throw new Error(body.error ?? "Voti non disponibili.");
        remember(address, body);
        setLoaded({ address, audit: body });
      } catch (reason) {
        if (!cancel) setFailed({ address, text: readableError(reason, "Voti non disponibili.") });
      }
    })();
    return () => { cancel = true; };
  }, [address, fantasyTeamId]);

  if (!week || !fantasyTeamId) return <p className="small muted">Nessuna giornata calcolata da mostrare.</p>;
  const rows = audit ? compactFromAudit(audit.players) : null;
  return (
    <section className="stack">
      <header className="page-head">
        <h1 className="section-title">Voti e pagelle</h1>
        <p className="small muted">{teamName} <InfoTip label="Voti e pagelle">Solo la tua squadra: titolari per ruolo, panchina nell&apos;ordine schierato e bonus di giornata.</InfoTip></p>
      </header>
      <div className="gw-stepper">
        <button className="ghost" type="button" aria-label="Giornata precedente" disabled={index <= 0} onClick={() => setChosen(weeks[index - 1]?.id ?? null)}>‹</button>
        <select aria-label="Giornata calcolata" value={week.id} onChange={(event) => setChosen(event.target.value)}>
          {weeks.map((item) => <option key={item.id} value={item.id}>Giornata {item.number}</option>)}
        </select>
        <button className="ghost" type="button" aria-label="Giornata successiva" disabled={index >= weeks.length - 1} onClick={() => setChosen(weeks[index + 1]?.id ?? null)}>›</button>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {rows ? (
        <article className="card">
          <CompactLineup
            starters={rows.starters}
            bench={rows.bench}
            bonuses={audit ? {
              captain: audit.modifiers.captain.points,
              fairPlay: audit.modifiers.fairPlay.points,
              defense: audit.modifiers.defense.modifier,
              defenseOn: audit.modifiers.defense.enabled,
              correction: audit.sum.correction,
            } : null}
          />
          <p className="small muted">Fantapunti {audit ? formatNumber(audit.sum.total) : null}</p>
        </article>
      ) : error ? null : <p className="small muted">Carico i voti…</p>}
    </section>
  );
}
