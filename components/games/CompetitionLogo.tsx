"use client";

import { SurvivorLogo } from "@/components/games/SurvivorLogo";
import { useLogoByCode } from "@/components/TeamBadge";
import type { Competition } from "@/lib/survivor/competition";

/** Logo di Last Man Standing: l'ultimo rimasto in piedi sul podio, con la corona. */
function LmsLogo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 96" role="img" aria-label="Last Man Standing">
      <circle cx="48" cy="48" r="45" fill="none" stroke="currentColor" strokeWidth="3" />
      <g fill="currentColor">
        <path d="M36 23l-3-12 8 6 7-9 7 9 8-6-3 12z" />
        <circle cx="48" cy="33" r="7" />
        <path d="M40 43h16a5 5 0 0 1 5 5v14h-5.500v11h-6V61h-3v12h-6V62H35V48a5 5 0 0 1 5-5Z" />
        <path d="M30 76h36v7H30z" />
      </g>
      <g fill="currentColor" opacity="0.35">
        <path d="M14 80h12v3H14zM70 80h12v3H70z" />
      </g>
    </svg>
  );
}

/** In testa al gioco il logo della lega caricato in Admin › Colori sociali; senza, quello disegnato. */
export function CompetitionLogo({ competition, className }: { competition: Competition; className?: string }) {
  const logo = useLogoByCode(`lega ${competition}`);
  if (logo) return <img className={`${className ?? ""} league-logo`} src={logo} alt={competition === "premier" ? "Premier League" : "Serie A"} />;
  return competition === "premier" ? <LmsLogo className={className} /> : <SurvivorLogo className={className} />;
}
