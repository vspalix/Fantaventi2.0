/** Logo di FantaSurvivor: ne resta in piedi uno solo. */
export function SurvivorLogo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 96 96" role="img" aria-label="FantaSurvivor">
      <circle cx="48" cy="48" r="45" fill="none" stroke="currentColor" strokeWidth="3" />
      <g fill="currentColor">
        <circle cx="48" cy="24" r="7.5" />
        <path d="M43 34h10l13-13a3.6 3.6 0 0 1 5 5L58 40v15l5 17a3.8 3.8 0 0 1-7.300 2L48 58l-7.700 16a3.8 3.8 0 0 1-7.300-2l5-17V43l-12 7a3.600 3.600 0 0 1-3.600-6.200z" />
      </g>
      <g stroke="currentColor" strokeWidth="5" strokeLinecap="round" opacity="0.35">
        <path d="M19 71h11M66 71h11M33 82h8M55 82h8" />
      </g>
    </svg>
  );
}
