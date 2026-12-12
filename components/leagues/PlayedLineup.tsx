"use client";

import { InfoTip } from "@/components/InfoTip";
import { CompactLineup } from "@/components/lineups/CompactLineup";
import { formatPoints } from "@/components/leagues/hub-helpers";
import { compactFromLive, LIVE_NOTE } from "@/lib/lineups/compact-sheet";
import type { LiveLineupSheet } from "@/lib/types";

export function PlayedLineup({ sheet }: { sheet: LiveLineupSheet }) {
  return (
    <div className="stack">
      <section className="panel formation-card">
        <header className="live-head">
          <div>
            <h2>Giocatori in campo</h2>
            <p className="small muted">
              Proiezione in diretta
              <InfoTip label="Proiezione">{LIVE_NOTE} Anche difesa, bonus capitano e classifica ufficiale arrivano al calcolo.</InfoTip>
            </p>
          </div>
          <p className="live-total"><strong>{formatPoints(sheet.partialTotal)}</strong></p>
        </header>
        <CompactLineup {...compactFromLive(sheet)} />
      </section>
      {sheet.penalty != null ? (
        <p className="small">In questa lega chi non salva la formazione prende la penalità: {formatPoints(sheet.penalty)} punti.</p>
      ) : null}
    </div>
  );
}
