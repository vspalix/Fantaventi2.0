import Link from "next/link";
import { SurvivorLogo } from "@/components/games/SurvivorLogo";
import { SurvivorGame } from "@/components/survivor/SurvivorGame";
import { publicError } from "@/lib/server/api-error";
import { getSessionUser } from "@/lib/server/session";
import { playerScreen } from "@/lib/server/survivor/service";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function SurvivorPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  const user = hasPublicSupabaseEnv() ? await getSessionUser() : null;
  if (!user || !hasServiceSupabaseEnv()) {
    return (
      <section className="card stack survivor-hero">
        <SurvivorLogo className="game-logo" />
        <h1>FantaSurvivor</h1>
        <p>A ogni turno scegli una squadra di Serie A. Se vince vai avanti, se pareggia o perde sei fuori. Ne resta in piedi uno solo.</p>
        <Link className="primary" href="/accesso?nuovo=1">Crea il tuo account</Link>
        <Link className="ghost" href="/accesso">Ho già un account</Link>
      </section>
    );
  }
  try {
    const screen = await playerScreen(user.id, (await searchParams).torneo ?? null);
    return <SurvivorGame key={screen.view?.tournament.id ?? "none"} initial={screen} />;
  } catch (error) {
    return (
      <section className="card stack survivor-hero">
        <SurvivorLogo className="game-logo" />
        <h1>FantaSurvivor</h1>
        <p>{publicError("Schermata FantaSurvivor", error).message}</p>
      </section>
    );
  }
}
