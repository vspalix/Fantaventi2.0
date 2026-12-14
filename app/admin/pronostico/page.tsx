import { checkAdminPage } from "@/components/admin/AdminGate";
import { PronosticoDesk } from "@/components/admin/PronosticoDesk";
import { publicError } from "@/lib/server/api-error";
import { adminPronostici } from "@/lib/server/pronostico";

export default async function AdminPronosticoPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const data = await adminPronostici();
    return (
      <section className="sa-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Pronostico gratis</h1>
        </header>
        <PronosticoDesk initial={data} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Pronostico gratis</h1>
        </header>
        <p className="banner">{publicError("Admin: Pronostico gratis", error).message}</p>
      </section>
    );
  }
}
