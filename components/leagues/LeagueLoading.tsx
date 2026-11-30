"use client";

import { useParams, useSearchParams } from "next/navigation";
import { LeagueHub } from "@/components/leagues/LeagueHub";
import { recallHub } from "@/lib/hub-memory";
import { hubTabOf } from "@/lib/hub-tabs";

/**
 * Quello che si vede mentre la pagina di lega arriva. Se la lega è già stata vista compare
 * subito com'era, da leggere e senza tocchi; quella aggiornata la sostituisce appena arriva.
 */
export function LeagueLoading() {
  const { leagueId } = useParams<{ leagueId: string }>();
  const query = useSearchParams();
  // Un link a una giornata precisa aspetta: la versione tenuta ne mostrerebbe un'altra.
  const hub = query.get("giornata") ? null : recallHub(leagueId);
  if (!hub) {
    return (
      <div className="stack page-loading" aria-busy="true" aria-live="polite">
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-tabs" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
      </div>
    );
  }
  return (
    <div className="hub-preview" aria-busy="true" inert>
      <LeagueHub preview initial={hub} initialTab={hubTabOf(query.get("tab"))} initialTeam={query.get("squadra")} />
    </div>
  );
}
