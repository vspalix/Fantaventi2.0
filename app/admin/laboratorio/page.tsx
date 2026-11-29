import { checkAdminPage } from "@/components/admin/AdminGate";
import { LabDesk } from "@/components/admin/LabDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { loadTestLab } from "@/lib/server/test-lab";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function LabPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const lab = await loadTestLab(gate.user.id);
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Collaudo</h1>
        </header>
        <LabDesk lab={lab} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title">Collaudo</h1>
        <p className="banner">{publicError("Admin: Laboratorio", error).message}</p>
      </section>
    );
  }
}
