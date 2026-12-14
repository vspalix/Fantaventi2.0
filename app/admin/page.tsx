import { checkAdminPage } from "@/components/admin/AdminGate";
import { DashboardView } from "@/components/admin/DashboardView";
import { SetupNotice } from "@/components/SetupNotice";
import { publicError } from "@/lib/server/api-error";
import { loadDashboard } from "@/lib/server/admin-dashboard";
import { reportError } from "@/lib/server/error-report";
import { ambassadorCounts } from "@/lib/server/survivor/ambassador";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminDashboardPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const [data, ambassadors] = await Promise.all([
      loadDashboard(),
      // Se non si legge, la Dashboard si apre senza il riquadro.
      ambassadorCounts().catch(async (error: unknown) => {
        await reportError("Admin: conteggio Ambassador", error);
        return null;
      }),
    ]);
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Dashboard</h1>
          <p className="sa-muted">Stagione {data.seasonCode}</p>
        </header>
        <DashboardView data={data} ambassadors={ambassadors} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <h1 className="sa-title">Dashboard</h1>
        <p className="banner">{publicError("Admin: Dashboard", error).message}</p>
      </section>
    );
  }
}
