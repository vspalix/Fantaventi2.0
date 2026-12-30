import Link from "next/link";
import { checkAdminPage } from "@/components/admin/AdminGate";
import { PronosticoDesk } from "@/components/admin/PronosticoDesk";
import { ADMIN_GAMES } from "@/lib/admin-area";
import { publicError } from "@/lib/server/api-error";
import { reportError } from "@/lib/server/error-report";
import { syncPremierIfDue } from "@/lib/server/premier";
import { adminPronostici } from "@/lib/server/pronostico";
import { COMPETITIONS } from "@/lib/survivor/competition";

export default async function AdminPronosticoPage({ searchParams }: { searchParams: Promise<{ gioco?: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    // Gli orari di Premier si rileggono solo se sono vecchi; se Sky non risponde si usano quelli salvati.
    await syncPremierIfDue().catch((error: unknown) => reportError("Premier: calendario e risultati", error));
    const [data, { gioco }] = await Promise.all([adminPronostici(), searchParams]);
    const only = Object.values(COMPETITIONS).find((item) => item.game === gioco);
    return (
      <section className="sa-page">
        <Link href={only ? only.adminPath : ADMIN_GAMES.href} className="adl-back">‹ {only ? only.name : ADMIN_GAMES.label}</Link>
        <header className="sa-page-head">
          <h1 className="sa-title">Gioco bonus</h1>
        </header>
        <PronosticoDesk initial={data} only={only?.competition} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Gioco bonus</h1>
        </header>
        <p className="banner">{publicError("Admin: Gioco bonus", error).message}</p>
      </section>
    );
  }
}
