"use client";

import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { GAME_COOKIE, type Game } from "@/lib/game-choice";
import { GAME_HOMES, type GameId } from "@/lib/games";

const YEAR = 60 * 60 * 24 * 365;

/** `hidden` sono i giochi nascosti agli utenti che solo chi gestisce la piattaforma vede. */
export function GameChooser({ fantaventiLogo, visible, hidden }: { fantaventiLogo: string; visible: GameId[]; hidden: GameId[] }) {
  function open(game: Game) {
    document.cookie = `${GAME_COOKIE}=${game}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
    window.location.assign(GAME_HOMES[game]);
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
        <CompetitionLogo competition="serie-a" className="game-logo" />
        <strong>FantaSurvivor</strong>
        <small>Scegli chi vince. Vince l&apos;ultimo rimasto.</small>
        {hidden.includes("survivor") ? <small className="muted">Nascosto agli utenti: lo vedi solo tu.</small> : null}
      </button> : null}
      {visible.includes("lms") ? <button type="button" className="card game-tile" onClick={() => open("lms")}>
        <CompetitionLogo competition="premier" className="game-logo" />
        <strong>Last Man Standing</strong>
        <small>Come FantaSurvivor, sulla Premier League.</small>
        {hidden.includes("lms") ? <small className="muted">Nascosto agli utenti: lo vedi solo tu.</small> : null}
      </button> : null}
    </div>
  );
}
