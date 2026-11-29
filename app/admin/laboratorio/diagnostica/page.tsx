import { checkAdminPage } from "@/components/admin/AdminGate";
import { DiagnosticsDesk } from "@/components/admin/DiagnosticsDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { readOpsDiagnostics } from "@/lib/server/ops-diagnostics";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function DiagnosticsPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;
  try {
    const data = await readOpsDiagnostics();
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Diagnostica</h1>
        </header>
        <DiagnosticsDesk data={data} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title">Diagnostica</h1>
        <p className="banner">{publicError("Admin: Diagnostica", error).message}</p>
      </section>
    );
  }
}
