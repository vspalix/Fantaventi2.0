"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { GAME_COOKIE } from "@/lib/game-choice";
import { gameOfPath } from "@/lib/games";

const YEAR = 60 * 60 * 24 * 365;

/**
 * Chi apre una pagina di un gioco (da un link, una notifica, un invito) resta in quel gioco:
 * «Dashboard» e «/» lo riportano lì e non all'ultimo gioco scelto a mano.
 * Il cookie ricorda solo una preferenza: un gioco nascosto si ignora comunque sul server.
 */
export function GameMemory() {
  const pathname = usePathname();
  useEffect(() => {
    const game = gameOfPath(pathname);
    if (!game) return;
    if (document.cookie.split("; ").includes(`${GAME_COOKIE}=${game}`)) return;
    document.cookie = `${GAME_COOKIE}=${game}; path=/; max-age=${YEAR}; samesite=lax`;
  }, [pathname]);
  return null;
}
