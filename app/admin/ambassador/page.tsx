import { checkAdminPage } from "@/components/admin/AdminGate";
import { AmbassadorDesk } from "@/components/admin/AmbassadorDesk";
import { VenueDesk } from "@/components/admin/VenueDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { publicError } from "@/lib/server/api-error";
import { ambassadorAdminList } from "@/lib/server/survivor/ambassador";
import { venueAdminList } from "@/lib/server/survivor/venues";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminAmbassadorPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  try {
    const [view, venues] = await Promise.all([ambassadorAdminList(), venueAdminList()]);
    return (
      <section className="sa-page amb-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Ambassador</h1>
        </header>
        {view.ready ? <AmbassadorDesk initial={view} /> : <p className="sa-muted">Gli Ambassador non sono ancora attivi: manca la modifica al database.</p>}
        {venues.ready ? <VenueDesk initial={venues} /> : <p className="sa-muted">I locali col QR non sono ancora attivi: manca la modifica al database.</p>}
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <h1 className="sa-title">Ambassador</h1>
        <p className="banner">{publicError("Admin: Ambassador", error).message}</p>
      </section>
    );
  }
}
