import { checkAdminPage } from "@/components/admin/AdminGate";
import { FantaNav } from "@/components/admin/GameNav";
import { RegulationEditor } from "@/components/admin/RegulationEditor";
import { SetupNotice } from "@/components/SetupNotice";
import { listLeaguesForUser } from "@/lib/server/leagues";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function RulesEditorPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const leagues = (await listLeaguesForUser(gate.user.id))
      .filter((league) => league.isOwner)
      .map((league) => ({ id: league.id, name: league.name }));
    return (
      <section className="sa-page db-page">
        <FantaNav current="impostazioni" />
        <header className="sa-page-head">
          <h1 className="sa-title sa-title-sub">Regolamento</h1>
        </header>
        <RegulationEditor leagues={leagues} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title sa-title-sub">Regolamento</h1>
        <p className="banner">{publicError("Admin: Regolamento", error).message}</p>
      </section>
    );
  }
}
