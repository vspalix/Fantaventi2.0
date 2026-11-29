import { checkAdminPage } from "@/components/admin/AdminGate";
import { AuditList } from "@/components/admin/AuditList";
import { listAdminAudit } from "@/lib/server/audit";
import { publicError } from "@/lib/server/api-error";

export default async function AdminAuditPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const log = await listAdminAudit();
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Registro azioni</h1>
        </header>
        {log.ready ? <AuditList rows={log.rows} /> : <p className="banner">Il registro non è attivo: manca una modifica al database.</p>}
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title">Registro azioni</h1>
        <p className="banner">{publicError("Admin: Registro", error).message}</p>
      </section>
    );
  }
}
