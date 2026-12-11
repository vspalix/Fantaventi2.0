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
        <Link href="/player-survivor/regolamento">Regolamento</Link>
        <Link href="/player-survivor/faq">FAQ</Link>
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
        <section className="card lega-rows">
          <Link className="lega-row" href="/player-survivor/regolamento">
            <span className="lega-ico" aria-hidden="true">§</span>
            <span className="lega-text">
              <strong>Regolamento</strong>
              <small>Tutte le regole del gioco</small>
            </span>
            <span className="lega-go" aria-hidden="true">›</span>
          </Link>
          <Link className="lega-row" href="/player-survivor/faq">
            <span className="lega-ico" aria-hidden="true">?</span>
            <span className="lega-text">
              <strong>FAQ</strong>
              <small>Pari merito, scelte degli altri, rientro…</small>
            </span>
            <span className="lega-go" aria-hidden="true">›</span>
          </Link>
        </section>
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
