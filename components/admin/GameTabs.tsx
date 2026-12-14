"use client";

import { useState } from "react";
import { GAME_TABS, type GameTab } from "@/lib/admin-game-tabs";

export type { GameTab };

/** Le stesse quattro schede in ogni gioco a turni. */
export function GameTabs({ tab, onChange }: { tab: GameTab; onChange: (tab: GameTab) => void }) {
  return (
    <div className="gd-tabs" role="tablist" aria-label="Sezioni del gioco">
      {GAME_TABS.map((item) => (
        <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => onChange(item.id)}>{item.label}</button>
      ))}
    </div>
  );
}

export function useGameTab(initial: GameTab) {
  const [tab, setTab] = useState(initial);
  function open(next: GameTab) {
    setTab(next);
    // Ricaricando la pagina si torna sulla stessa scheda.
    window.history.replaceState(null, "", next === GAME_TABS[0].id ? window.location.pathname : `?scheda=${next}`);
  }
  return [tab, open] as const;
}
