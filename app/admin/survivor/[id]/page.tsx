import Link from "next/link";
import { checkAdminPage } from "@/components/admin/AdminGate";
import { SurvivorDesk } from "@/components/survivor/SurvivorDesk";
import { publicError } from "@/lib/server/api-error";
import { adminDetail } from "@/lib/server/survivor/admin";

export default async function AdminSurvivorTournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const detail = await adminDetail((await params).id);
    return (
      <section className="stack">
        <Link className="text-button sv-back" href="/admin/survivor">← Tutti i tornei</Link>
        <h1 className="section-title">{detail.tournament.name}</h1>
        <SurvivorDesk key={detail.tournament.id} initial={detail} />
      </section>
    );
  } catch (error) {
    return (
      <section className="stack">
        <Link className="text-button sv-back" href="/admin/survivor">← Tutti i tornei</Link>
        <p className="banner">{publicError("Admin: torneo FantaSurvivor", error).message}</p>
      </section>
    );
  }
}
