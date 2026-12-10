"use client";

import { useId } from "react";
import { TeamBadge, useClubColors } from "@/components/TeamBadge";
import { clubByName } from "@/lib/club-colors";
import { SHIELD_PATTERNS, type ShieldPattern } from "@/lib/survivor/shields";

const OUTLINE = "M2 3H30V19C30 27 23 32 16 35C9 32 2 27 2 19Z";
/** Sotto questa grandezza la sigla non si legge: il nome è comunque scritto accanto. */
const CODE_FROM = 40;

function Motif({ pattern, color }: { pattern: ShieldPattern; color: string }) {
  if (pattern === "stripes") return <path d="M7.6 0h5.6v36H7.6zM18.8 0h5.6v36h-5.6z" fill={color} />;
  if (pattern === "halves") return <path d="M16 0h16v36H16z" fill={color} />;
  if (pattern === "band") return <path d="M0 3h32v9H0z" fill={color} />;
  if (pattern === "chevron") return <path d="M2 3L16 17L30 3V11L16 25L2 11Z" fill={color} />;
  if (pattern === "sash") return <path d="M32 0V12L0 36V26Z" fill={color} />;
  return <path d="M13 0H19V14H32V20H19V36H13V20H0V14H13Z" fill={color} />;
}

/** Lo scudetto di FantaSurvivor, con i colori impostati in Admin › Colori sociali. */
export function SurvivorBadge({ teamName, size = 16 }: { teamName: string; size?: number }) {
  const colors = useClubColors(teamName);
  const club = clubByName(teamName);
  const clip = useId().replace(/:/g, "");
  if (!club) return <TeamBadge teamName={teamName} size={size} />;
  const labelled = size >= CODE_FROM;
  return (
    <svg className="team-badge sv-shield" width={size} height={size} viewBox="0 0 32 36" aria-hidden="true">
      <clipPath id={clip}>
        <path d={OUTLINE} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="32" height="36" fill={colors[0]} />
        <Motif pattern={SHIELD_PATTERNS[club.code] ?? "halves"} color={colors[1]} />
        {labelled ? (
          <>
            <rect className="sv-shield-label" x="4" y="13.5" width="24" height="11" rx="3" />
            <text className="sv-shield-code" x="16" y="21.7" textAnchor="middle">{club.short}</text>
          </>
        ) : null}
      </g>
      <path className="sv-shield-line" d={OUTLINE} strokeWidth={labelled ? 1.2 : 1.8} />
    </svg>
  );
}
