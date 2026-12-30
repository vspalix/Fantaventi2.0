// Dove porta il QR di un locale: benvenuto, poi accesso o scelta del gioco.
import type { Metadata } from "next";
import Link from "next/link";
import { comingSoon, visibleGames } from "@/lib/games";
import { publicError } from "@/lib/server/api-error";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { readHiddenGames } from "@/lib/server/platform-settings";
import { getSessionUser } from "@/lib/server/session";
import { venueByCode } from "@/lib/server/survivor/venues";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { COMPETITIONS } from "@/lib/survivor/competition";
import { venueHref } from "@/lib/survivor/venue";

export const metadata: Metadata = { title: "Invito", robots: { index: false } };

export default async function VenuePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    const venue = hasPublicSupabaseEnv() && hasServiceSupabaseEnv() ? await venueByCode(code) : null;
    if (!venue) {
      return (
        <section className="card stack survivor-hero">
          <h1>Questo invito non è più attivo</h1>
          <p>Puoi comunque entrare e giocare.</p>
          <Link className="primary" href="/">Vai al sito</Link>
        </section>
      );
    }
    const [user, hidden] = await Promise.all([getSessionUser(), readHiddenGames()]);
    const admin = user ? await isSuperAdmin(user.id).catch(() => false) : false;
    const shown = visibleGames(hidden, admin);
    const games = Object.values(COMPETITIONS).filter((item) => shown.includes(item.game) && !comingSoon(item.game, admin));
    const back = encodeURIComponent(venueHref(venue.code));
    return (
      <section className="card stack survivor-hero">
        <p className="small muted">Ti invita</p>
        <h1>{venue.name}</h1>
        {games.length === 0 ? <p>In questo momento non ci sono giochi aperti. Torna presto.</p> : (
          <>
            <p>Una squadra a turno: se vince vai avanti, altrimenti sei fuori. L&apos;ultimo che resta, vince.</p>
            {user ? (
              <>
                <p>{games.length > 1 ? "Scegli dove giocare. Il codice è già inserito." : "Il codice è già inserito."}</p>
                {games.map((game) => (
                  <Link key={game.competition} className="primary" href={game.path}>{game.name}</Link>
                ))}
              </>
            ) : (
              <>
                <Link className="primary" href={`/accesso?nuovo=1&next=${back}`}>Crea il tuo account</Link>
                <Link className="ghost" href={`/accesso?next=${back}`}>Ho già un account</Link>
              </>
            )}
          </>
        )}
      </section>
    );
  } catch (error) {
    return (
      <section className="card stack survivor-hero">
        <h1>Invito</h1>
        <p>{publicError("Pagina del QR", error).message}</p>
      </section>
    );
  }
}
