import { checkAdminPage } from "@/components/admin/AdminGate";
import { GameBar } from "@/components/admin/GameBar";
import { gameSettingsBlocks } from "@/components/admin/GameSettingsBlocks";
import { PlayerSurvivorDesk } from "@/components/player-survivor/Desk";
import { gameTab } from "@/lib/admin-game-tabs";
import { publicError } from "@/lib/server/api-error";
import { adminDetail, adminList } from "@/lib/server/player-survivor/service";

export default async function AdminPlayerSurvivorPage({ searchParams }: { searchParams: Promise<{ scheda?: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const [query, list, blocks] = await Promise.all([searchParams, adminList(), gameSettingsBlocks("player-survivor")]);
    const main = list.tournaments.find((item) => item.status === "open") ?? list.tournaments[0];
    return (
      <section className="sa-page">
        <GameBar current="player-survivor" />
        <header className="sa-page-head">
          <h1 className="sa-title">Player Survivor</h1>
        </header>
        <PlayerSurvivorDesk initial={list} initialDetail={main ? await adminDetail(main.id) : null} initialTab={gameTab(query.scheda, main ? "riepilogo" : "impostazioni")} settings={blocks} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <GameBar current="player-survivor" />
        <h1 className="sa-title">Player Survivor</h1>
        <p className="banner">{publicError("Admin: Player Survivor", error).message}</p>
      </section>
    );
  }
}
