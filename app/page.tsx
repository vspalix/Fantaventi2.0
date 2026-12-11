import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RememberBoard } from "@/components/home/HomeCache";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { LegalLinks } from "@/components/LegalLinks";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { FANTAVENTI_CHIPS, FANTAVENTI_TAGLINE, GameCard, PLAYER_SURVIVOR_CHIPS, PLAYER_SURVIVOR_TAGLINE, PREMIER_CLUBS, SERIE_A_HOME_CLUBS } from "@/components/games/GameCard";
import { GAME_COOKIE, gameLanding } from "@/lib/game-choice";
import { DEFAULT_HIDDEN, GAME_HOMES, landingGames } from "@/lib/games";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { readHiddenGames } from "@/lib/server/platform-settings";
import { loadHomeBoard } from "@/lib/server/home-board";
import { publicError } from "@/lib/server/api-error";
import { getSessionUser } from "@/lib/server/session";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { COMPETITIONS } from "@/lib/survivor/competition";

export default async function HomePage() {
  const brand = await readBrand();
  const user = hasPublicSupabaseEnv() ? await getSessionUser() : null;
  if (user && hasServiceSupabaseEnv()) {
    // La prima volta si sceglie il gioco, poi si resta in quello scelto.
    const landing = gameLanding((await cookies()).get(GAME_COOKIE)?.value, (await gamesFor(user.id)).visible);
    if (landing === "chooser") redirect("/giochi");
    if (landing !== "fantaventi") redirect(GAME_HOMES[landing]);
    try {
      const board = await loadHomeBoard(user.id);
      return (
        <>
          <RememberBoard board={board} />
          <HomeDashboard board={board} logoUrl={brand.logoUrl} />
        </>
      );
    } catch (error) {
      return (
        <section className="card">
          <h2>Home non disponibile</h2>
          <p>{publicError("Schermata Home", error).message}</p>
        </section>
      );
    }
  }

  // Chi non ha fatto l'accesso vede solo i giochi che l'admin non ha nascosto. Se le impostazioni non si leggono, valgono quelli nascosti di partenza.
  const shown = landingGames(hasServiceSupabaseEnv() ? await readHiddenGames().catch(() => [...DEFAULT_HIDDEN]) : [...DEFAULT_HIDDEN]);

  return (
    <div className="survivor-landing">
      <header className="survivor-landing__hero">
        <h1>Un solo vincitore!</h1>
        <p>Scegli, resisti, sopravvivi.</p>
      </header>
      <section className="survivor-landing__competitions" aria-label="Scegli la sfida" data-count={shown.length}>
        {shown.includes("survivor") ? <GameCard
          logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
          title="FantaSurvivor"
          subtitle="Serie A"
          clubs={SERIE_A_HOME_CLUBS}
          clubsLabel="Squadre di Serie A"
        /> : null}
        {shown.includes("lms") ? <GameCard
          logo={<CompetitionLogo competition="premier" className="game-logo survivor-landing__logo" />}
          title={COMPETITIONS.premier.name}
          subtitle="Premier League"
          clubs={PREMIER_CLUBS}
          clubsLabel="Squadre della Premier League"
        /> : null}
        {shown.includes("fantaventi") ? <GameCard
          logo={<img className="game-logo survivor-landing__logo" src={brand.logoUrl || "/icons/icon-192.png"} alt="" />}
          title="FantaVenti"
          subtitle={FANTAVENTI_TAGLINE}
          chips={FANTAVENTI_CHIPS}
          chipsLabel="Come funziona"
        /> : null}
        {shown.includes("player-survivor") ? <GameCard
          logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
          title="Player Survivor"
          subtitle={PLAYER_SURVIVOR_TAGLINE}
          chips={PLAYER_SURVIVOR_CHIPS}
          chipsLabel="I ruoli"
        /> : null}
      </section>
      <LegalLinks />
    </div>
  );
}
