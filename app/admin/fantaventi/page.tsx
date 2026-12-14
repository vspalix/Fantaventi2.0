import { checkAdminPage } from "@/components/admin/AdminGate";
import { Leagues, Matchday, Todos } from "@/components/admin/DashboardView";
import { FantaNav, LinkRows } from "@/components/admin/GameNav";
import { SetupNotice } from "@/components/SetupNotice";
import { ADMIN_LINKS } from "@/lib/admin-area";
import { publicError } from "@/lib/server/api-error";
import { loadDashboard } from "@/lib/server/admin-dashboard";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminFantaVentiPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const data = await loadDashboard();
    return (
      <section className="sa-page db-page">
        <FantaNav current="riepilogo">
          <h1 className="sa-title">FantaVenti</h1>
        </FantaNav>
        <div className="db">
          {data.problems.length > 0 ? <Todos todos={data.problems} /> : null}
          <div className="db-grid">
            <Matchday week={data.week} />
            <Leagues leagues={data.leagues} week={data.week} />
          </div>
          <LinkRows rows={[ADMIN_LINKS.votes]} />
        </div>
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <FantaNav current="riepilogo">
          <h1 className="sa-title">FantaVenti</h1>
        </FantaNav>
        <p className="banner">{publicError("Admin: FantaVenti", error).message}</p>
      </section>
    );
  }
}
