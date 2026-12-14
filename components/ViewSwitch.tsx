"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { adminDestination, playerDestination } from "@/lib/admin-switch";
import { GAME_COOKIE } from "@/lib/game-choice";

/** Dove si era nel gioco, per tornarci. */
const LAST_KEY = "fv-last-player";
const YEAR = 60 * 60 * 24 * 365;

function SwapIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 8.500h13.500M15 5l3.500 3.500L15 12M19 15.500H5.500M9 12l-3.500 3.500L9 19" />
    </svg>
  );
}

/**
 * Il passaggio tra il gioco e l'area admin, come tra ospite e host: sempre in alto a destra,
 * con lo stesso disegno, e resta sullo stesso gioco. La pagina si ricarica per intero,
 * così intestazione e menu sono quelli giusti.
 */
export function ViewSwitch({ to, className = "", href, compact = false }: { to: "host" | "player"; className?: string; href?: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);

  // Tornando indietro con il browser la pagina può riapparire com'era: la schermata di passaggio va tolta.
  useEffect(() => {
    const reset = () => setBusy(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  function go() {
    if (busy) return;
    setBusy(true);
    const { pathname, search } = window.location;
    let target = href;
    let game: string | null = null;
    // La memoria del browser può essere chiusa: il passaggio avviene lo stesso.
    let last: string | null = null;
    try {
      if (to === "host") window.localStorage.setItem(LAST_KEY, `${pathname}${search}`);
      else last = window.localStorage.getItem(LAST_KEY);
    } catch {
      last = null;
    }
    if (!target) {
      if (to === "host") target = adminDestination(pathname);
      else {
        const back = playerDestination(pathname, new URLSearchParams(search).get("gioco"), last);
        target = back.path;
        game = back.game;
      }
    }
    // Il cookie dice solo quale menu mostrare: i permessi li controlla ogni pagina admin sul server.
    // Scriverlo qui evita un giro di rete prima di cambiare schermata.
    document.cookie = `fv-view=${to}; path=/; max-age=${YEAR}; samesite=lax`;
    if (game) document.cookie = `${GAME_COOKIE}=${game}; path=/; max-age=${YEAR}; samesite=lax`;
    window.location.assign(target);
  }

  const label = to === "host" ? "Passa all'area Admin" : "Torna al gioco";
  return (
    <>
      <button type="button" className={`${compact ? "" : "view-switch "}${className}`.trim()} aria-label={compact ? label : undefined} title={compact ? label : undefined} disabled={busy} onClick={go}>
        <SwapIcon />
        {compact ? (to === "player" ? <span>Gioco</span> : null) : label}
      </button>
      {busy ? createPortal(
        <div className="view-flip" role="status">
          <span className="view-flip-coin"><SwapIcon /></span>
          <strong>{to === "host" ? "Area Admin" : "Torni al gioco"}</strong>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
