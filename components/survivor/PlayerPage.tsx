// La pagina del giocatore, la stessa per Survivor e Last Man Standing.
import { cookies } from "next/headers";
import Link from "next/link";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { entryLabel } from "@/components/games/GameCard";
import { NameGate } from "@/components/survivor/NameGate";
import { SurvivorGame } from "@/components/survivor/SurvivorGame";
import { messageIn } from "@/lib/i18n/messages";
import { translator } from "@/lib/i18n/language";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { comingSoon } from "@/lib/games";
import { publicError } from "@/lib/server/api-error";
import { getLanguage } from "@/lib/server/language";
import { missingName } from "@/lib/server/player-name";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { pronosticoFor } from "@/lib/server/pronostico";
import { getSessionUser } from "@/lib/server/session";
import { playerScreen } from "@/lib/server/survivor/service";
import { venueByCode } from "@/lib/server/survivor/venues";
import { readEntryStatus } from "@/lib/server/survivor/entry-status";
import { reportError } from "@/lib/server/error-report";
import { VENUE_COOKIE } from "@/lib/survivor/venue";
import { cleanLinkCode, friendCookie } from "@/lib/survivor/invite";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { WRITE_COOKIE, writeMark } from "@/lib/survivor/write-mark";

export async function PlayerPage({ competition, wanted }: { competition: Competition; wanted: string | null }) {
  const game = COMPETITIONS[competition];
  const user = hasPublicSupabaseEnv() ? await getSessionUser() : null;
  // L'utente è già letto: la lingua non costa altre attese.
  const language = await getLanguage();
  const t = translator(language);
  // Il ruolo si legge solo per un gioco non ancora aperto; se non si legge, vale quello di tutti.
  const tester = comingSoon(game.game) && user && hasServiceSupabaseEnv() ? await isSuperAdmin(user.id).catch(async (error: unknown) => {
    await reportError(`${game.name}: ruolo admin`, error);
    return false;
  }) : false;
  if (comingSoon(game.game, tester)) {
    return (
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <em className="game-slogan">{t(game.slogan, game.sloganEn)}</em>
        <p className="survivor-landing__status">Coming soon</p>
        <p>{t("Questo gioco non è ancora aperto. Intanto gioca a Survivor.", "This game isn't open yet. Play Survivor in the meantime.")}</p>
        <Link className="primary" href={COMPETITIONS["serie-a"].path}>{t("Vai a Survivor", "Go to Survivor")}</Link>
      </section>
    );
  }
  if (!user || !hasServiceSupabaseEnv()) {
    // Prima di registrarsi si sa se si può ancora entrare nel torneo.
    const entry = hasServiceSupabaseEnv() ? await readEntryStatus().catch(async (error: unknown) => {
      await reportError(`${game.name}: iscrizioni aperte`, error);
      return null;
    }) : null;
    const status = entryLabel(entry?.[competition], t);
    const back = `next=${encodeURIComponent(game.path)}`;
    const started = entry?.[competition] === "closed";
    const invited = cleanLinkCode((await cookies()).get(friendCookie(competition))?.value);
    return (
      <section className="card stack survivor-hero">
        <LanguageSwitch />
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <em className="game-slogan">{t(game.slogan, game.sloganEn)}</em>
        <p>{t(`Una squadra di ${game.league} a turno: se vince vai avanti, se pareggia o perde sei fuori. L'ultimo che resta, vince.`, `One ${game.league} team every round: if it wins you go through, if it draws or loses you're out. The last one standing wins.`)}</p>
        {status ? <p className="survivor-landing__status">{status}</p> : null}
        {invited && !started ? <p>{t("Hai un invito: il codice", "You have an invitation: the code")} <strong>{invited}</strong> {t("è salvato e lo trovi già scritto dopo la registrazione.", "is saved, and you'll find it already filled in after you sign up.")}</p> : null}
        {started ? (
          <p className="muted">
            {t("Questo torneo è già partito e non si può più entrare. Crea l'account adesso: sei pronto per il prossimo e intanto leggi come funziona.", "This tournament has already started and entries are closed. Create your account now to be ready for the next one, and read how it works in the meantime.")}
          </p>
        ) : null}
        <Link className="primary" href={`/accesso?nuovo=1&${back}`}>{started ? t("Crea l'account per il prossimo torneo", "Create your account for the next tournament") : t("Crea il tuo account", "Create your account")}</Link>
        <Link className="ghost" href={`/accesso?${back}`}>{t("Ho già un account", "I already have an account")}</Link>
        <Link href={`${game.path}/regolamento`}>{t("Regolamento", "Rules")}</Link>
        <Link href={`${game.path}/faq`}>FAQ</Link>
      </section>
    );
  }
  try {
    const jar = await cookies();
    const [screen, admin, pronostico, venue, unnamed] = await Promise.all([
      playerScreen(user.id, wanted, Date.now(), competition, writeMark(jar.get(WRITE_COOKIE)?.value)),
      // Se il ruolo non si legge, il gioco si apre lo stesso senza il tasto.
      isSuperAdmin(user.id).catch(async (error: unknown) => {
        await reportError(`${game.name}: ruolo admin`, error);
        return false;
      }),
      // Lo stesso per il pronostico: il guasto si segnala, la home si apre.
      pronosticoFor(user.id, competition).catch((error) => {
        publicError("Gioco bonus", error);
        return null;
      }),
      // Il codice del QR è un di più: se non si legge, si scrive a mano.
      venueByCode(jar.get(VENUE_COOKIE)?.value).catch(async (error: unknown) => {
        await reportError("Codice del QR", error);
        return null;
      }),
      // Se il nome non si legge non si blocca nessuno: si chiederà alla prossima apertura.
      missingName(user.id).catch(async (error: unknown) => {
        await reportError(`${game.name}: nome e cognome`, error);
        return null;
      }),
    ]);
    if (unnamed) return <NameGate initial={unnamed} />;
    return (
      <div className="stack">
        <SurvivorGame key={screen.view?.tournament.id ?? "none"} initial={screen} pronostico={pronostico} venue={venue} invited={cleanLinkCode(jar.get(friendCookie(competition))?.value)} />
      </div>
    );
  } catch (error) {
    return (
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <p>{messageIn(language, publicError(`Schermata ${game.name}`, error).message)}</p>
      </section>
    );
  }
}
