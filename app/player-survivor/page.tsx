import Link from "next/link";
import { PlayerSurvivorGame } from "@/components/player-survivor/Game";
import { ViewSwitch } from "@/components/ViewSwitch";
import { publicError } from "@/lib/server/api-error";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { playerScreen } from "@/lib/server/player-survivor/service";
import { getSessionUser } from "@/lib/server/session";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function PlayerSurvivorPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  const user = hasPublicSupabaseEnv() ? await getSessionUser() : null;
  if (!user || !hasServiceSupabaseEnv()) {
    return (
      <section className="card stack">
        <h1>Player Survivor</h1>
        <p>Per giocare serve l&apos;accesso.</p>
        <Link className="primary" href="/accesso">Accedi</Link>
      </section>
    );
  }
  const wanted = (await searchParams).torneo ?? null;
  try {
    const superAdmin = await isSuperAdmin(user.id);
    const screen = await playerScreen(user.id, superAdmin, wanted);
    return (
      <div className="stack">
        <h1 className="section-title">Player Survivor</h1>
        <PlayerSurvivorGame initial={screen} />
        {superAdmin ? <ViewSwitch to="host" href="/admin/player-survivor" /> : null}
      </div>
    );
  } catch (error) {
    return (
      <section className="card stack">
        <h1>Player Survivor</h1>
        <p>{publicError("Schermata Player Survivor", error).message}</p>
      </section>
    );
  }
}
