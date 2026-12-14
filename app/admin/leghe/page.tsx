import { checkAdminPage } from "@/components/admin/AdminGate";
import { FantaNav } from "@/components/admin/GameNav";
import { LeagueDirectory } from "@/components/admin/LeagueDirectory";
import { SetupNotice } from "@/components/SetupNotice";
import { loadLeagueDirectory } from "@/lib/server/admin-leagues";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminLeaguesPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const directory = await loadLeagueDirectory();
    const real = directory.leagues.filter((league) => !league.sandbox);
    const teams = real.reduce((sum, league) => sum + league.teams, 0);
    return (
      <section className="sa-page db-page">
        <FantaNav current="leghe" />
        <header className="sa-page-head">
          <h1 className="sa-title sa-title-sub">Leghe</h1>
          <p className="sa-muted">{real.length} {real.length === 1 ? "lega" : "leghe"} · {teams} {teams === 1 ? "squadra" : "squadre"}</p>
        </header>
        <LeagueDirectory week={directory.week} leagues={directory.leagues} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title sa-title-sub">Leghe</h1>
        <p className="banner">{publicError("Admin: Leghe", error).message}</p>
      </section>
    );
  }
}
