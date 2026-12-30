// La pagina di un gioco nel pannello admin: stesse schede per Survivor e Last Man Standing, dati separati.
import { checkAdminPage } from "@/components/admin/AdminGate";
import { GameBar } from "@/components/admin/GameBar";
import { gameSettingsBlocks } from "@/components/admin/GameSettingsBlocks";
import { SurvivorDesk } from "@/components/survivor/SurvivorDesk";
import { SurvivorTournaments } from "@/components/survivor/SurvivorTournaments";
import { TournamentPicker } from "@/components/survivor/TournamentPicker";
import { gameTab } from "@/lib/admin-game-tabs";
import { publicError } from "@/lib/server/api-error";
import { readGameFee } from "@/lib/server/platform-settings";
import { adminDetail, adminList } from "@/lib/server/survivor/admin";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

export async function AdminGame({ competition, id, tab }: { competition: Competition; id?: string; tab?: string }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  const game = COMPETITIONS[competition];
  try {
    const [data, blocks, fee] = await Promise.all([adminList(competition), gameSettingsBlocks(game.game), readGameFee(competition)]);
    const current = data.tournaments.filter((item) => !item.archived);
    // Il torneo chiesto; se non c'è, quello vero aperto, poi uno aperto, poi l'ultimo.
    const chosen = id
      ?? (current.find((item) => !item.isTest && item.status === "open")
        ?? current.find((item) => item.status === "open")
        ?? current[0])?.id;
    const detail = chosen ? await adminDetail(chosen) : null;
    const settings = (
      <>
        <h2 className="sa-cap">Tornei</h2>
        <SurvivorTournaments competition={competition} tournaments={data.tournaments} matchdays={data.matchdays} />
        {blocks}
      </>
    );
    return (
      <section className="sa-page sv">
        <GameBar current={game.game} />
        <header className="sa-page-head">
          <h1 className="sa-title">{game.name}</h1>
          {/* Il nome del torneo serve solo se non si legge già nella scelta qui sotto o nel titolo. */}
          {detail && data.tournaments.length === 1 && detail.tournament.name !== game.name ? <p className="sa-muted">{detail.tournament.name}</p> : null}
        </header>
        {detail ? (
          <>
            {data.tournaments.length > 1 ? <TournamentPicker path={game.adminPath} current={detail.tournament.id} tournaments={data.tournaments} /> : null}
            <SurvivorDesk
              key={detail.tournament.id}
              initial={detail}
              initialTab={gameTab(tab, detail.players.length === 0 ? "impostazioni" : "riepilogo")}
              settings={settings}
              archived={data.tournaments.some((item) => item.id === chosen && item.archived)}
              fee={fee}
            />
          </>
        ) : settings}
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <GameBar current={game.game} />
        <h1 className="sa-title">{game.name}</h1>
        <p className="banner">{publicError(`Admin: ${game.name}`, error).message}</p>
      </section>
    );
  }
}
