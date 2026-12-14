"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { gameSection, gameSectionHref } from "@/lib/admin-switch";
import { GAME_IDS, GAME_SHORT_NAMES, type GameId } from "@/lib/games";

/** In cima a ogni gioco: un tocco e si è sull'altro, nella stessa scheda. */
export function GameBar({ current }: { current: GameId }) {
  const pathname = usePathname();
  const section = gameSection(pathname, useSearchParams().get("scheda"));
  return (
    <nav className="dh-chips" aria-label="Cambia gioco">
      {GAME_IDS.map((game) => (
        <Link key={game} href={gameSectionHref(game, section)} aria-current={game === current ? "page" : undefined}>{GAME_SHORT_NAMES[game]}</Link>
      ))}
    </nav>
  );
}
