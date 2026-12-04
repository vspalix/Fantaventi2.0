"use client";

import { SurvivorLogo } from "@/components/games/SurvivorLogo";
import { GAME_COOKIE, type Game } from "@/lib/game-choice";

const YEAR = 60 * 60 * 24 * 365;

export function GameChooser({ fantaventiLogo }: { fantaventiLogo: string }) {
  function open(game: Game) {
    document.cookie = `${GAME_COOKIE}=${game}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
    window.location.assign(game === "survivor" ? "/survivor" : "/");
  }

  return (
    <div className="games">
      <button type="button" className="card game-tile" onClick={() => open("fantaventi")}>
        <img className="game-logo" src={fantaventiLogo} alt="" />
        <strong>FantaVenti</strong>
        <small>Venti calciatori, una formazione a giornata.</small>
      </button>
      <button type="button" className="card game-tile" onClick={() => open("survivor")}>
        <SurvivorLogo className="game-logo" />
        <strong>FantaSurvivor</strong>
        <small>Scegli chi vince. Vince l&apos;ultimo rimasto.</small>
      </button>
    </div>
  );
}
