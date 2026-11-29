import { checkAdminPage } from "@/components/admin/AdminGate";
import { BadgeDesk } from "@/components/admin/BadgeDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function ClubColorsPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;
  return (
    <section className="sa-page db-page">
      <header className="sa-page-head">
        <h1 className="sa-title">Colori sociali</h1>
      </header>
      <BadgeDesk />
    </section>
  );
}
