import { checkAdminPage } from "@/components/admin/AdminGate";
import { SurvivorTournaments } from "@/components/survivor/SurvivorTournaments";
import { publicError } from "@/lib/server/api-error";
import { adminList } from "@/lib/server/survivor/admin";

export default async function AdminSurvivorPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const data = await adminList();
    return (
      <section className="stack sv">
        <h1 className="section-title">FantaSurvivor</h1>
        <SurvivorTournaments tournaments={data.tournaments} matchdays={data.matchdays} />
      </section>
    );
  } catch (error) {
    return (
      <section className="stack">
        <h1 className="section-title">FantaSurvivor</h1>
        <p className="banner">{publicError("Admin: FantaSurvivor", error).message}</p>
      </section>
    );
  }
}
