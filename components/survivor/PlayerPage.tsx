// La pagina del giocatore, la stessa per Survivor e Last Man Standing.
import { cookies } from "next/headers";
import Link from "next/link";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { ViewSwitch } from "@/components/ViewSwitch";
import { SurvivorGame } from "@/components/survivor/SurvivorGame";
import { publicError } from "@/lib/server/api-error";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { pronosticoFor } from "@/lib/server/pronostico";
import { getSessionUser } from "@/lib/server/session";
import { playerScreen } from "@/lib/server/survivor/service";
import { venueByCode } from "@/lib/server/survivor/venues";
import { reportError } from "@/lib/server/error-report";
import { VENUE_COOKIE } from "@/lib/survivor/venue";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { WRITE_COOKIE, writeMark } from "@/lib/survivor/write-mark";

export async function PlayerPage({ competition, wanted }: { competition: Competition; wanted: string | null }) {
  const game = COMPETITIONS[competition];
  const user = hasPublicSupabaseEnv() ? await getSessionUser() : null;
  if (!user || !hasServiceSupabaseEnv()) {
    return (
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <em className="game-slogan">{game.slogan}</em>
        <p>Una squadra di {game.league} a turno: se vince vai avanti, se pareggia o perde sei fuori. L&apos;ultimo che resta, vince.</p>
        <Link className="primary" href="/accesso?nuovo=1">Crea il tuo account</Link>
        <Link className="ghost" href="/accesso">Ho già un account</Link>
        <Link href={`${game.path}/regolamento`}>Regolamento</Link>
        <Link href={`${game.path}/faq`}>FAQ</Link>
      </section>
    );
  }
  try {
    const jar = await cookies();
    const [screen, admin, pronostico, venue] = await Promise.all([
      playerScreen(user.id, wanted, Date.now(), competition, writeMark(jar.get(WRITE_COOKIE)?.value)),
      // Se il ruolo non si legge, il gioco si apre lo stesso senza il tasto.
      isSuperAdmin(user.id).catch(() => false),
      // Lo stesso per il pronostico: il guasto si segnala, la home si apre.
      pronosticoFor(user.id, competition).catch((error) => {
        publicError("Pronostico gratis", error);
        return null;
      }),
      // Il codice del QR è un di più: se non si legge, si scrive a mano.
      venueByCode(jar.get(VENUE_COOKIE)?.value).catch(async (error: unknown) => {
        await reportError("Codice del QR", error);
        return null;
      }),
    ]);
    return (
      <div className="stack">
        <SurvivorGame key={screen.view?.tournament.id ?? "none"} initial={screen} pronostico={pronostico} venue={venue} />
        {admin ? <ViewSwitch to="host" href={game.adminPath} /> : null}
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
