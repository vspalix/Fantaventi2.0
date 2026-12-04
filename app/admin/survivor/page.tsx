import { checkAdminPage } from "@/components/admin/AdminGate";
import Link from "next/link";
import { SurvivorDesk } from "@/components/survivor/SurvivorDesk";
import { SurvivorTournaments } from "@/components/survivor/SurvivorTournaments";
import { publicError } from "@/lib/server/api-error";
import { adminDetail, adminList } from "@/lib/server/survivor/admin";

export default async function AdminSurvivorPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const data = await adminList();
    // In evidenza il torneo vero aperto; se non c'è, quello di prova più recente.
    const main = data.tournaments.find((item) => !item.isTest && item.status === "open")
      ?? data.tournaments.find((item) => item.status === "open");
    const detail = main ? await adminDetail(main.id) : null;
    return (
      <section className="stack sv">
        <h1 className="section-title">FantaSurvivor</h1>
        {detail ? (
          <>
            <h2>{detail.tournament.name}</h2>
            <SurvivorDesk key={detail.tournament.id} initial={detail} homeOnly />
            <Link className="primary sv-manage" href={`/admin/survivor/${detail.tournament.id}`}>Gestisci giocatori, turno e impostazioni</Link>
            <h2>Tornei</h2>
          </>
        ) : null}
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
