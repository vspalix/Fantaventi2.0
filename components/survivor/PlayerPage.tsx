// La pagina del giocatore, la stessa per Survivor e Last Man Standing.
import { cookies } from "next/headers";
import Link from "next/link";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { entryLabel } from "@/components/games/GameCard";
import { NameGate } from "@/components/survivor/NameGate";
import { SurvivorGame } from "@/components/survivor/SurvivorGame";
import { comingSoon } from "@/lib/games";
import { publicError } from "@/lib/server/api-error";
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
        <em className="game-slogan">{game.slogan}</em>
        <p className="survivor-landing__status">Coming soon</p>
        <p>Questo gioco non è ancora aperto. Intanto gioca a Survivor.</p>
        <Link className="primary" href={COMPETITIONS["serie-a"].path}>Vai a Survivor</Link>
      </section>
    );
  }
  if (!user || !hasServiceSupabaseEnv()) {
    // Prima di registrarsi si sa se si può ancora entrare nel torneo.
    const entry = hasServiceSupabaseEnv() ? await readEntryStatus().catch(async (error: unknown) => {
      await reportError(`${game.name}: iscrizioni aperte`, error);
      return null;
    }) : null;
    const status = entryLabel(entry?.[competition]);
    const back = `next=${encodeURIComponent(game.path)}`;
    const started = entry?.[competition] === "closed";
    const invited = cleanLinkCode((await cookies()).get(friendCookie(competition))?.value);
    return (
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <em className="game-slogan">{game.slogan}</em>
        <p>Una squadra di {game.league} a turno: se vince vai avanti, se pareggia o perde sei fuori. L&apos;ultimo che resta, vince.</p>
        {status ? <p className="survivor-landing__status">{status}</p> : null}
        {invited && !started ? <p>Hai un invito: il codice <strong>{invited}</strong> è salvato e lo trovi già scritto dopo la registrazione.</p> : null}
        {started ? (
          <p className="muted">
            Questo torneo è già partito e non si può più entrare. Crea l&apos;account adesso: sei pronto per il prossimo
            e intanto leggi come funziona.
          </p>
        ) : null}
        <Link className="primary" href={`/accesso?nuovo=1&${back}`}>{started ? "Crea l'account per il prossimo torneo" : "Crea il tuo account"}</Link>
        <Link className="ghost" href={`/accesso?${back}`}>Ho già un account</Link>
        <Link href={`${game.path}/regolamento`}>Regolamento</Link>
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
        <p>{publicError(`Schermata ${game.name}`, error).message}</p>
      </section>
    );
  }
}
