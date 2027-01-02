import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RememberBoard } from "@/components/home/HomeCache";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { LegalLinks } from "@/components/LegalLinks";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { entryLabel, fantaventiChips, fantaventiTagline, GAME_BADGES, GameCard, playerSurvivorChips, playerSurvivorTagline, PREMIER_CLUBS, SERIE_A_HOME_CLUBS } from "@/components/games/GameCard";
import { GAME_COOKIE, gameLanding } from "@/lib/game-choice";
import { DEFAULT_HIDDEN, GAME_HOMES, landingGames } from "@/lib/games";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { readHiddenGames } from "@/lib/server/platform-settings";
import { loadHomeBoard } from "@/lib/server/home-board";
import { messageIn } from "@/lib/i18n/messages";
import { getLanguage, getT } from "@/lib/server/language";
import { publicError } from "@/lib/server/api-error";
import { getSessionUser } from "@/lib/server/session";
import { reportError } from "@/lib/server/error-report";
import { readEntryStatus } from "@/lib/server/survivor/entry-status";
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
          <h2>{(await getT())("Home non disponibile", "Home unavailable")}</h2>
          <p>{messageIn(await getLanguage(), publicError("Schermata Home", error).message)}</p>
        </section>
      );
    }
  }

  // Chi non ha fatto l'accesso vede solo i giochi che l'admin non ha nascosto. Se le impostazioni non si leggono, valgono quelli nascosti di partenza.
  const [shown, entry, t] = await Promise.all([
    hasServiceSupabaseEnv()
      ? readHiddenGames().catch(async (error: unknown) => {
        await reportError("Home: giochi nascosti", error);
        return [...DEFAULT_HIDDEN];
      }).then(landingGames)
      : Promise.resolve(landingGames([...DEFAULT_HIDDEN])),
    hasServiceSupabaseEnv() ? readEntryStatus().catch(async (error: unknown) => {
      await reportError("Home: iscrizioni aperte", error);
      return null;
    }) : Promise.resolve(null),
    getT(),
  ]);

  // Se tutti i tornei visibili sono già partiti, chi arriva non deve restare con un vicolo cieco.
  const tournaments = [shown.includes("survivor") ? entry?.["serie-a"] : null, shown.includes("lms") && !GAME_BADGES.lms ? entry?.premier : null].filter(Boolean);
  const tournamentsStarted = tournaments.length > 0 && tournaments.every((status) => status === "closed");
  return (
    <div className="survivor-landing">
      <LanguageSwitch />
      <header className="survivor-landing__hero">
        <img className="brand-logo" src="/brand/logo.svg" alt="Kickoff Community" />
        <h1>{t("Un solo vincitore!", "Only one winner!")}</h1>
        <p>{t("Scegli, resisti, sopravvivi.", "Pick, hold on, survive.")}</p>
      </header>
      <section className="survivor-landing__competitions" aria-label={t("Scegli la sfida", "Choose your challenge")} data-count={shown.length}>
        {shown.includes("survivor") ? <GameCard
          logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
          title="Survivor"
          subtitle="Serie A"
          clubs={SERIE_A_HOME_CLUBS}
          clubsLabel={t("Squadre di Serie A", "Serie A teams")}
          status={entryLabel(entry?.["serie-a"], t)}
          href={GAME_HOMES.survivor}
        /> : null}
        {shown.includes("lms") ? <GameCard
          logo={<CompetitionLogo competition="premier" className="game-logo survivor-landing__logo" />}
          title={COMPETITIONS.premier.name}
          subtitle="Premier League"
          clubs={PREMIER_CLUBS}
          clubsLabel={t("Squadre della Premier League", "Premier League teams")}
          status={entryLabel(entry?.premier, t)}
          badge={GAME_BADGES.lms}
          href={GAME_HOMES.lms}
        /> : null}
        {shown.includes("fantaventi") ? <GameCard
          logo={<img className="game-logo survivor-landing__logo" src={brand.logoUrl || "/icons/fantaventi.png"} alt="" />}
          title="FantaVenti"
          subtitle={fantaventiTagline(t)}
          chips={fantaventiChips(t)}
          chipsLabel={t("Come funziona", "How it works")}
          href="/accesso"
        /> : null}
        {shown.includes("player-survivor") ? <GameCard
          logo={<CompetitionLogo competition="serie-a" className="game-logo survivor-landing__logo" />}
          title="Player Survivor"
          subtitle={playerSurvivorTagline(t)}
          chips={playerSurvivorChips(t)}
          chipsLabel={t("I ruoli", "Positions")}
          href={GAME_HOMES["player-survivor"]}
        /> : null}
      </section>
      <section className="card how-to" aria-label={t("Come si gioca", "How to play")}>
        <h2>{t("Come si gioca", "How to play")}</h2>
        <ol>
          <li>{t("A ogni turno scegli una squadra.", "Pick one team every round.")}</li>
          <li>{t("Se vince vai avanti, se pareggia o perde sei fuori.", "If it wins you go through; if it draws or loses you're out.")}</li>
          <li>{t("L'ultimo che resta, vince.", "The last one standing wins.")}</li>
        </ol>
        <p className="how-to__links">
          <Link href="/survivor/regolamento">{t("Regolamento", "Rules")}</Link>
          <Link href="/survivor/faq">FAQ</Link>
        </p>
      </section>
      {tournamentsStarted ? (
        <p className="muted survivor-landing__note">
          {t("I tornei in corso sono già partiti. Crea l'account adesso: ti fai trovare pronto quando ne apriamo uno nuovo.", "The current tournaments have already started. Create your account now and you'll be ready when we open a new one.")}
          {" "}<Link href="/accesso?nuovo=1">{t("Crea il tuo account", "Create your account")}</Link>
        </p>
      ) : null}
      <LegalLinks />
    </div>
  );
}
