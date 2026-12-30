"use client";

import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { entryLabel, FANTAVENTI_CHIPS, FANTAVENTI_TAGLINE, GAME_BADGES, GameCard, PLAYER_SURVIVOR_CHIPS, PLAYER_SURVIVOR_TAGLINE, PREMIER_CLUBS, SERIE_A_HOME_CLUBS } from "@/components/games/GameCard";
import { GAME_COOKIE, type Game } from "@/lib/game-choice";
import { GAME_HOMES, type GameId } from "@/lib/games";
import { COMPETITIONS } from "@/lib/survivor/competition";
import type { EntryStatus } from "@/lib/server/survivor/entry-status";

const YEAR = 60 * 60 * 24 * 365;
const HIDDEN_NOTE = "Nascosto agli utenti: lo vedi solo tu.";

/** `hidden` sono i giochi nascosti agli utenti che solo chi gestisce la piattaforma vede. Le schede sono le stesse della pagina iniziale. */
export function GameChooser({ fantaventiLogo, visible, hidden, entry = null }: { fantaventiLogo: string; visible: GameId[]; hidden: GameId[]; entry?: EntryStatus | null }) {
  function open(game: Game) {
    document.cookie = `${GAME_COOKIE}=${game}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
    window.location.assign(GAME_HOMES[game]);
  }
  const note = (game: GameId) => (hidden.includes(game) ? HIDDEN_NOTE : undefined);

  return (
    <div className="survivor-landing__competitions" data-count={visible.length}>
      {visible.includes("fantaventi") ? <GameCard
        logo={<img className="game-logo survivor-landing__logo" src={fantaventiLogo} alt="" />}
        title="FantaVenti"
        subtitle={FANTAVENTI_TAGLINE}
        chips={FANTAVENTI_CHIPS}
        chipsLabel="Come funziona"
        note={note("fantaventi")}
        onClick={() => open("fantaventi")}
      /> : null}
      {visible.includes("survivor") ? <GameCard
        logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
        title={COMPETITIONS["serie-a"].name}
        subtitle="Serie A"
        clubs={SERIE_A_HOME_CLUBS}
        clubsLabel="Squadre di Serie A"
        status={entryLabel(entry?.["serie-a"])}
        note={note("survivor")}
        onClick={() => open("survivor")}
      /> : null}
      {visible.includes("lms") ? <GameCard
        logo={<CompetitionLogo competition="premier" className="game-logo survivor-landing__logo" />}
        title={COMPETITIONS.premier.name}
        subtitle="Premier League"
        clubs={PREMIER_CLUBS}
        clubsLabel="Squadre della Premier League"
        status={entryLabel(entry?.premier)}
        badge={GAME_BADGES.lms}
        note={note("lms")}
        onClick={() => open("lms")}
      /> : null}
      {visible.includes("player-survivor") ? <GameCard
        logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
        title="Player Survivor"
        subtitle={PLAYER_SURVIVOR_TAGLINE}
        chips={PLAYER_SURVIVOR_CHIPS}
        chipsLabel="I ruoli"
        note={note("player-survivor")}
        onClick={() => open("player-survivor")}
      /> : null}
    </div>
  );
}
