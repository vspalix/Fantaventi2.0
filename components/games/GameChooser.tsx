"use client";

import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { GAME_COOKIE, type Game } from "@/lib/game-choice";
import { GAME_HOMES, type GameId } from "@/lib/games";
import { COMPETITIONS } from "@/lib/survivor/competition";

const YEAR = 60 * 60 * 24 * 365;

/**
 * `hidden` sono i giochi nascosti agli utenti che solo chi gestisce la piattaforma vede.
 * `playerSurvivor`: il gioco in prova, per ora solo per chi gestisce la piattaforma.
 */
export function GameChooser({ fantaventiLogo, visible, hidden, playerSurvivor }: { fantaventiLogo: string; visible: GameId[]; hidden: GameId[]; playerSurvivor: boolean }) {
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
        <em className="game-slogan">{COMPETITIONS["serie-a"].slogan}</em>
        <small>{COMPETITIONS["serie-a"].pitch}</small>
        {hidden.includes("survivor") ? <small className="muted">Nascosto agli utenti: lo vedi solo tu.</small> : null}
      </button> : null}
      {visible.includes("lms") ? <button type="button" className="card game-tile" onClick={() => open("lms")}>
        <CompetitionLogo competition="premier" className="game-logo" />
        <strong>Last Man Standing</strong>
        <em className="game-slogan">{COMPETITIONS.premier.slogan}</em>
        <small>{COMPETITIONS.premier.pitch}</small>
        {hidden.includes("lms") ? <small className="muted">Nascosto agli utenti: lo vedi solo tu.</small> : null}
      </button> : null}
      {playerSurvivor ? <button type="button" className="card game-tile" onClick={() => window.location.assign("/player-survivor")}>
        <CompetitionLogo competition="serie-a" className="game-logo" />
        <strong>Player Survivor</strong>
        <small>Un difensore, un centrocampista e un attaccante a giornata.</small>
        <small className="muted">In prova: lo vedi solo tu.</small>
      </button> : null}
    </div>
  );
}
