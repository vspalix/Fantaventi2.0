"use client";

import { useT } from "@/components/i18n/LanguageProvider";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { entryLabel, fantaventiChips, fantaventiTagline, GAME_BADGES, GameCard, playerSurvivorChips, playerSurvivorTagline, PREMIER_CLUBS, SERIE_A_HOME_CLUBS } from "@/components/games/GameCard";
import { GAME_COOKIE, type Game } from "@/lib/game-choice";
import { GAME_HOMES, type GameId } from "@/lib/games";
import { COMPETITIONS } from "@/lib/survivor/competition";
import type { EntryStatus } from "@/lib/server/survivor/entry-status";

const YEAR = 60 * 60 * 24 * 365;

/** `hidden` sono i giochi nascosti agli utenti che solo chi gestisce la piattaforma vede. Le schede sono le stesse della pagina iniziale. */
export function GameChooser({ fantaventiLogo, visible, hidden, entry = null }: { fantaventiLogo: string; visible: GameId[]; hidden: GameId[]; entry?: EntryStatus | null }) {
  const t = useT();
  function open(game: Game) {
    document.cookie = `${GAME_COOKIE}=${game}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
    window.location.assign(GAME_HOMES[game]);
  }
  const note = (game: GameId) => (hidden.includes(game) ? t("Nascosto agli utenti: lo vedi solo tu.", "Hidden from users: only you can see it.") : undefined);

  return (
    <div className="survivor-landing__competitions" data-count={visible.length}>
      {visible.includes("fantaventi") ? <GameCard
        logo={<img className="game-logo survivor-landing__logo" src={fantaventiLogo} alt="" />}
        title="FantaVenti"
        subtitle={fantaventiTagline(t)}
        chips={fantaventiChips(t)}
        chipsLabel={t("Come funziona", "How it works")}
        note={note("fantaventi")}
        onClick={() => open("fantaventi")}
      /> : null}
      {visible.includes("survivor") ? <GameCard
        logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
        title={COMPETITIONS["serie-a"].name}
        subtitle="Serie A"
        clubs={SERIE_A_HOME_CLUBS}
        clubsLabel={t("Squadre di Serie A", "Serie A teams")}
        status={entryLabel(entry?.["serie-a"], t)}
        note={note("survivor")}
        onClick={() => open("survivor")}
      /> : null}
      {visible.includes("lms") ? <GameCard
        logo={<CompetitionLogo competition="premier" className="game-logo survivor-landing__logo" />}
        title={COMPETITIONS.premier.name}
        subtitle="Premier League"
        clubs={PREMIER_CLUBS}
        clubsLabel={t("Squadre della Premier League", "Premier League teams")}
        status={entryLabel(entry?.premier, t)}
        badge={GAME_BADGES.lms}
        note={note("lms")}
        onClick={() => open("lms")}
      /> : null}
      {visible.includes("player-survivor") ? <GameCard
        logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
        title="Player Survivor"
        subtitle={playerSurvivorTagline(t)}
        chips={playerSurvivorChips(t)}
        chipsLabel={t("I ruoli", "Positions")}
        note={note("player-survivor")}
        onClick={() => open("player-survivor")}
      /> : null}
    </div>
  );
}
