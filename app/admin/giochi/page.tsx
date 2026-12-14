import { checkAdminPage } from "@/components/admin/AdminGate";
import { GameList } from "@/components/admin/DashboardView";
import { SetupNotice } from "@/components/SetupNotice";
import { weekStatusLabel } from "@/lib/admin-matchday";
import { publicError } from "@/lib/server/api-error";
import { loadAdminLeagues } from "@/lib/server/admin-area";
import { loadTurnGames } from "@/lib/server/admin-games";
import { readHiddenGames } from "@/lib/server/platform-settings";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminGamesPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const [leagues, turns, hidden] = await Promise.all([loadAdminLeagues(), loadTurnGames(), readHiddenGames()]);
    const { week } = leagues;
    const fanta = week ? `Giornata ${week.number} · ${weekStatusLabel(week.status, leagues.locked).toLowerCase()}` : "Nessuna giornata";
    return (
      <section className="sa-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Giochi</h1>
        </header>
        <GameList games={[{ game: "fantaventi", status: fanta }, ...turns.games]} hidden={hidden} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <h1 className="sa-title">Giochi</h1>
        <p className="banner">{publicError("Admin: Giochi", error).message}</p>
      </section>
    );
  }
}
