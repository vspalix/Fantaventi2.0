import Link from "next/link";
import { SurvivorLogo } from "@/components/games/SurvivorLogo";
import { ViewSwitch } from "@/components/ViewSwitch";
import { SurvivorGame } from "@/components/survivor/SurvivorGame";
import { publicError } from "@/lib/server/api-error";
import { isSuperAdmin } from "@/lib/server/platform-role";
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
        <p>A ogni turno scegli una squadra di Serie A. Se vince vai avanti, se pareggia o perde sei fuori. Vince l&apos;ultimo rimasto.</p>
        <Link className="primary" href="/accesso?nuovo=1">Crea il tuo account</Link>
        <Link className="ghost" href="/accesso">Ho già un account</Link>
      </section>
    );
  }
  try {
    const [screen, admin] = await Promise.all([
      playerScreen(user.id, (await searchParams).torneo ?? null),
      // Se il ruolo non si legge, il gioco si apre lo stesso senza il tasto.
      isSuperAdmin(user.id).catch(() => false),
    ]);
    return (
      <div className="stack">
        <SurvivorGame key={screen.view?.tournament.id ?? "none"} initial={screen} />
        {admin ? <ViewSwitch to="host" href="/admin/survivor" /> : null}
      </div>
    );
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
