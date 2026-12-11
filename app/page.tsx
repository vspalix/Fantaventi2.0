import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RememberBoard } from "@/components/home/HomeCache";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { LegalLinks } from "@/components/LegalLinks";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { TeamBadge } from "@/components/TeamBadge";
import { GAME_COOKIE, gameLanding } from "@/lib/game-choice";
import { GAME_HOMES, landingGames } from "@/lib/games";
import { SERIE_A_CLUBS } from "@/lib/club-colors";
import { PREMIER_CLUBS } from "@/lib/premier/clubs";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { readHiddenGames } from "@/lib/server/platform-settings";
import { loadHomeBoard } from "@/lib/server/home-board";
import { publicError } from "@/lib/server/api-error";
import { getSessionUser } from "@/lib/server/session";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { COMPETITIONS } from "@/lib/survivor/competition";

const SERIE_A_HOME_CLUBS = SERIE_A_CLUBS.filter(({ code }) => !["cremonese", "pisa", "verona"].includes(code));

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

  // Chi non ha fatto l'accesso vede solo i giochi che l'admin non ha nascosto. Se le impostazioni non si leggono, si mostrano tutti.
  const shown = landingGames(hasServiceSupabaseEnv() ? await readHiddenGames().catch(() => []) : []);

  return (
    <div className="survivor-landing">
      <header className="survivor-landing__hero">
        <h1>Un solo vincitore!</h1>
        <p>Scegli, resisti, sopravvivi.</p>
      </header>
      <section className="survivor-landing__competitions" aria-label="Scegli la sfida" data-count={shown.length}>
        {shown.includes("survivor") ? <article className="card survivor-landing__competition">
          <CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />
          <div className="survivor-landing__competition-heading">
            <h2>Survivor</h2>
            <p>Serie A</p>
          </div>
          <ul className="survivor-landing__teams" aria-label="Squadre di Serie A">
            {SERIE_A_HOME_CLUBS.map((club) => (
              <li key={club.code} className="survivor-team-logo">
                <span role="img" aria-label={`Logo ${club.name}`}>
                  <TeamBadge teamName={club.name} size={30} />
                </span>
              </li>
            ))}
          </ul>
        </article> : null}
        {shown.includes("lms") ? <article className="card survivor-landing__competition">
          <CompetitionLogo competition="premier" className="game-logo survivor-landing__logo" />
          <div className="survivor-landing__competition-heading">
            <h2>{COMPETITIONS.premier.name}</h2>
            <p>Premier League</p>
          </div>
          <ul className="survivor-landing__teams" aria-label="Squadre della Premier League">
            {PREMIER_CLUBS.map((club) => (
              <li key={club.code} className="survivor-team-logo">
                <span role="img" aria-label={`Logo ${club.name}`}>
                  <TeamBadge teamName={club.name} size={30} />
                </span>
              </li>
            ))}
          </ul>
        </article> : null}
      </section>
      <LegalLinks />
    </div>
  );
}
