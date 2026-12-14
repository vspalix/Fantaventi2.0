import { checkAdminPage } from "@/components/admin/AdminGate";
import { FantaNav } from "@/components/admin/GameNav";
import { ImportVoti } from "@/components/admin/ImportVoti";
import { SetupNotice } from "@/components/SetupNotice";
import { publicError } from "@/lib/server/api-error";
import { loadImportOptions } from "@/lib/server/import-quotations";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function ImportVotiPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const options = await loadImportOptions(gate.user.id);
    return (
      <section className="sa-page db-page">
        <FantaNav current="giornata" />
        <header className="sa-page-head">
          <h1 className="sa-title sa-title-sub">Voti</h1>
        </header>
        <ImportVoti options={{ gameweeks: options.gameweeks, voteProviders: options.voteProviders, activeSeasonId: options.activeSeasonId }} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title sa-title-sub">Voti</h1>
        <p className="banner">{publicError("Admin: Voti", error).message}</p>
      </section>
    );
  }
}
