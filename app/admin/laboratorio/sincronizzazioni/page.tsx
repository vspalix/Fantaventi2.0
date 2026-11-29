import { checkAdminPage } from "@/components/admin/AdminGate";
import { SyncDesk } from "@/components/admin/SyncDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { readSyncLogs, readSystemSettings } from "@/lib/server/system-settings";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function SyncSettingsPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const [settings, logs] = await Promise.all([readSystemSettings(), readSyncLogs(30)]);
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Letture e sveglie</h1>
        </header>
        <SyncDesk initial={settings} initialLogs={logs} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title">Letture e sveglie</h1>
        <p className="banner">{publicError("Admin: Letture e sveglie", error).message}</p>
      </section>
    );
  }
}
