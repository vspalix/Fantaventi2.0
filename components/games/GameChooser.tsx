"use client";

import { SurvivorLogo } from "@/components/games/SurvivorLogo";
import { GAME_COOKIE, type Game } from "@/lib/game-choice";
import type { GameId } from "@/lib/games";

const YEAR = 60 * 60 * 24 * 365;

/** `hidden` sono i giochi nascosti agli utenti che solo chi gestisce la piattaforma vede. */
export function GameChooser({ fantaventiLogo, visible, hidden }: { fantaventiLogo: string; visible: GameId[]; hidden: GameId[] }) {
  function open(game: Game) {
    document.cookie = `${GAME_COOKIE}=${game}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
    window.location.assign(game === "survivor" ? "/survivor" : "/");
  }

  return (
    <div className="games">
      {visible.includes("fantaventi") ? <button type="button" className="card game-tile" onClick={() => open("fantaventi")}>
        <img className="game-logo" src={fantaventiLogo} alt="" />
        <strong>FantaVenti</strong>
        <small>Venti calciatori, una formazione a giornata.</small>
        {hidden.includes("fantaventi") ? <small className="muted">Nascosto agli utenti: lo vedi solo tu.</small> : null}
      </button> : null}
      {visible.includes("survivor") ? <button type="button" className="card game-tile" onClick={() => open("survivor")}>
        <SurvivorLogo className="game-logo" />
        <strong>FantaSurvivor</strong>
        <small>Scegli chi vince. Vince l&apos;ultimo rimasto.</small>
        {hidden.includes("survivor") ? <small className="muted">Nascosto agli utenti: lo vedi solo tu.</small> : null}
      </button> : null}
    </div>
  );
}
