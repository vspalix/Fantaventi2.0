import { checkAdminPage } from "@/components/admin/AdminGate";
import { PlayerSurvivorDesk } from "@/components/player-survivor/Desk";
import { publicError } from "@/lib/server/api-error";
import { adminDetail, adminList } from "@/lib/server/player-survivor/service";

export default async function AdminPlayerSurvivorPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const list = await adminList();
    const main = list.tournaments.find((item) => item.status === "open") ?? list.tournaments[0];
    return (
      <section className="stack">
        <h1 className="section-title">Player Survivor</h1>
        <PlayerSurvivorDesk initial={list} initialDetail={main ? await adminDetail(main.id) : null} />
      </section>
    );
  } catch (error) {
    return (
      <section className="stack">
        <h1 className="section-title">Player Survivor</h1>
        <p className="banner">{publicError("Admin: Player Survivor", error).message}</p>
      </section>
    );
  }
}
