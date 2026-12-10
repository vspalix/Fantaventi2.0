// Le due pagine del pannello admin, le stesse per FantaSurvivor e Last Man Standing.
import Link from "next/link";
import { checkAdminPage } from "@/components/admin/AdminGate";
import { SurvivorDesk } from "@/components/survivor/SurvivorDesk";
import { SurvivorTournaments } from "@/components/survivor/SurvivorTournaments";
import { publicError } from "@/lib/server/api-error";
import { adminDetail, adminList } from "@/lib/server/survivor/admin";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

export async function AdminHome({ competition }: { competition: Competition }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  const game = COMPETITIONS[competition];
  try {
    const data = await adminList(competition);
    // In evidenza il torneo vero aperto; se non c'è, quello di prova più recente.
    const main = data.tournaments.find((item) => !item.isTest && item.status === "open")
      ?? data.tournaments.find((item) => item.status === "open");
    const detail = main ? await adminDetail(main.id) : null;
    return (
      <section className="stack sv">
        <h1 className="section-title">{game.name}</h1>
        {detail ? (
          <>
            <h2>{detail.tournament.name}</h2>
            <SurvivorDesk key={detail.tournament.id} initial={detail} homeOnly />
            <Link className="primary sv-manage" href={`${game.adminPath}/${detail.tournament.id}`}>Gestisci giocatori, turno e impostazioni</Link>
            <h2>Tornei</h2>
          </>
        ) : null}
        <SurvivorTournaments competition={competition} tournaments={data.tournaments} matchdays={data.matchdays} />
      </section>
    );
  } catch (error) {
    return (
      <section className="stack">
        <h1 className="section-title">{game.name}</h1>
        <p className="banner">{publicError(`Admin: ${game.name}`, error).message}</p>
      </section>
    );
  }
}

export async function AdminTournament({ competition, id }: { competition: Competition; id: string }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  const game = COMPETITIONS[competition];
  const back = <Link className="text-button sv-back" href={game.adminPath}>← Tutti i tornei</Link>;
  try {
    const detail = await adminDetail(id);
    return (
      <section className="stack">
        {back}
        <h1 className="section-title">{detail.tournament.name}</h1>
        <SurvivorDesk key={detail.tournament.id} initial={detail} />
      </section>
    );
  } catch (error) {
    return (
      <section className="stack">
        {back}
        <p className="banner">{publicError(`Admin: torneo ${game.name}`, error).message}</p>
      </section>
    );
  }
}
