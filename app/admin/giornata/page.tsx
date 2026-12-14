import { checkAdminPage } from "@/components/admin/AdminGate";
import { FantaNav, LinkRows } from "@/components/admin/GameNav";
import { MatchdayDesk } from "@/components/admin/MatchdayDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { ADMIN_LINKS } from "@/lib/admin-area";
import { loadTestLab } from "@/lib/server/test-lab";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const lab = await loadTestLab(gate.user.id);
    return (
      <section className="sa-page db-page">
        <FantaNav current="giornata" />
        <header className="sa-page-head">
          <h1 className="sa-title sa-title-sub">Giornata</h1>
          <p className="sa-muted">Vale per tutte le leghe</p>
        </header>
        <MatchdayDesk initial={lab} />
        <LinkRows rows={[ADMIN_LINKS.votes]} />
      </section>
    );
  } catch (error) {
    return (
      <section className="stack">
        <header>
          <h1 className="section-title">Giornata</h1>
        </header>
        <p className="banner">{publicError("Admin", error).message}</p>
      </section>
    );
  }
}
