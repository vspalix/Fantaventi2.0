import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RememberBoard } from "@/components/home/HomeCache";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { HowToPlay } from "@/components/home/HowToPlay";
import { LegalLinks } from "@/components/LegalLinks";
import { GAME_COOKIE, gameLanding } from "@/lib/game-choice";
import { GAME_HOMES } from "@/lib/games";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { loadHomeBoard } from "@/lib/server/home-board";
import { publicError } from "@/lib/server/api-error";
import { getSessionUser } from "@/lib/server/session";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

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

  return (
    <div className="landing stack">
      <section className="hero">
        {brand.logoUrl ? <img className="round-logo" src={brand.logoUrl} alt="" /> : null}
        <h1>Costruisci la rosa. Invita la lega.</h1>
        <p className="lede">Il fantacalcio gratuito tra amici con venti scelte: un calciatore per ogni club di Serie A.</p>
        <div className="landing-actions">
          <Link className="primary" href="/accesso?nuovo=1">Crea il tuo account gratis</Link>
          <Link className="ghost" href="/accesso">Ho già un account</Link>
        </div>
      </section>
      <section className="card stack">
        <h2>Come si gioca in 3 passi</h2>
        <HowToPlay />
      </section>
      <section className="card stack">
        <h2>In breve</h2>
        <ul className="landing-points">
          <li>Gratis: niente crediti, quote o premi in denaro.</li>
          <li>Crei la tua lega e inviti gli amici con un link.</li>
          <li>Voti e bonus arrivano a fine partita, con la classifica in diretta.</li>
          <li>Se dimentichi di schierare, la lega ha una regola per te.</li>
        </ul>
        <Link className="ghost" href="/regolamento">Leggi il regolamento</Link>
      </section>
      <LegalLinks />
    </div>
  );
}
