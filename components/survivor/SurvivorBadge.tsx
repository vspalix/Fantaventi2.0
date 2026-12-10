"use client";

import { useId } from "react";
import { TeamBadge, useClubColors, useClubLogo } from "@/components/TeamBadge";
import { clubByName } from "@/lib/club-colors";
import { SHIELD_PATTERNS, SHIELD_SYMBOLS, type ShieldPattern } from "@/lib/survivor/shields";

const OUTLINE = "M2 3H30V19C30 27 23 32 16 35C9 32 2 27 2 19Z";
/** Sotto questa grandezza il simbolo diventa una macchia: restano colori e motivo. */
const SYMBOL_FROM = 28;

function Motif({ pattern, color }: { pattern: ShieldPattern; color: string }) {
  if (pattern === "stripes") return <path d="M7.6 0h5.6v36H7.6zM18.8 0h5.6v36h-5.6z" fill={color} />;
  if (pattern === "halves") return <path d="M16 0h16v36H16z" fill={color} />;
  if (pattern === "band") return <path d="M0 3h32v7H0z" fill={color} />;
  if (pattern === "chevron") return <path d="M2 3L16 13L30 3V9L16 19L2 9Z" fill={color} />;
  if (pattern === "sash") return <path d="M32 0V12L0 36V26Z" fill={color} />;
  return <path d="M13 0H19V14H32V20H19V36H13V20H0V14H13Z" fill={color} />;
}

/** Lo scudetto dei giochi a eliminazione: lo stemma caricato in Admin › Colori sociali, altrimenti quello disegnato. */
export function SurvivorBadge({ teamName, size = 16 }: { teamName: string; size?: number }) {
  const colors = useClubColors(teamName);
  const logo = useClubLogo(teamName);
  const club = clubByName(teamName);
  const clip = useId().replace(/:/g, "");
  if (!club) return <TeamBadge teamName={teamName} size={size} />;
  if (logo) return <img className="team-badge sv-shield" src={logo} alt="" width={size} height={size} />;
  const symbol = size >= SYMBOL_FROM ? SHIELD_SYMBOLS[club.code] : undefined;
  return (
    <svg className="team-badge sv-shield" width={size} height={size} viewBox="0 0 32 36" aria-hidden="true">
      <clipPath id={clip}>
        <path d={OUTLINE} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="32" height="36" fill={colors[0]} />
        <Motif pattern={SHIELD_PATTERNS[club.code] ?? "halves"} color={colors[1]} />
      </g>
      <path className="sv-shield-line" d={OUTLINE} strokeWidth={symbol ? 1.1 : 1.8} />
      {symbol ? (
        <g transform="translate(16 17.5)">
          <circle className="sv-shield-disc" r="10.2" />
          <path className="sv-shield-ink" d={symbol.fill} />
          {symbol.line ? <path className="sv-shield-stroke" d={symbol.line} /> : null}
          {symbol.cut ? <path className="sv-shield-cut" d={symbol.cut} /> : null}
        </g>
      ) : null}
    </svg>
  );
}
