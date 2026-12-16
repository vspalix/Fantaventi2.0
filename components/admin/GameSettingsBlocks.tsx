import type { ReactNode } from "react";
import { AutoAlertsPanel } from "@/components/admin/AutoAlertsPanel";
import { LinkRows } from "@/components/admin/GameNav";
import { GameSettings } from "@/components/admin/GameSettings";
import { SurvivorAlertsPanel } from "@/components/admin/SurvivorAlertsPanel";
import { ADMIN_GROUPS, ADMIN_LINKS } from "@/lib/admin-area";
import type { GameId } from "@/lib/games";
import { reportIfTechnical } from "@/lib/server/error-report";
import { previewLineupReminder } from "@/lib/server/lineup-reminder";
import { loadAutoAlerts } from "@/lib/server/messages";
import { readGameFee, readGamePay, readHiddenGames, readSurvivorAlerts } from "@/lib/server/platform-settings";
import type { Competition } from "@/lib/survivor/competition";

/** Una parte che non si legge non spegne le altre. */
const attempt = <T,>(where: string, read: Promise<T>): Promise<T | null> => read.catch((error: unknown) => {
  reportIfTechnical(`Admin: impostazioni, ${where}`, error);
  return null;
});

const shared = (href: string) => ADMIN_GROUPS.flatMap((group) => group.sections).find((section) => section.href === href)!;
const PLAYERS = shared("/admin/calciatori");
const READS = shared("/admin/laboratorio/sincronizzazioni");

/** Survivor e Last Man Standing: stessi riquadri, valori separati per ciascuno. */
async function survivorBlocks(game: "survivor" | "lms", competition: Competition): Promise<ReactNode> {
  const [hidden, pay, fee, alerts] = await Promise.all([
    readHiddenGames(),
    readGamePay(competition),
    readGameFee(competition),
    attempt("avvisi", readSurvivorAlerts(competition)),
  ]);
  return (
    <>
      <h2 className="sa-cap">Il gioco</h2>
      <GameSettings game={game} hidden={hidden} competition={competition} pay={pay} fee={fee} />
      <div className="db gd adm">
        {/* Il riquadro mostra solo il gioco chiesto: l'altro valore non viene letto né toccato. */}
        <SurvivorAlertsPanel only={competition} setup={alerts ? { "serie-a": alerts, premier: alerts } : null} />
      </div>
      <LinkRows rows={[
        { ...ADMIN_LINKS.pronostico, href: `${ADMIN_LINKS.pronostico.href}?gioco=${game}` },
        { ...ADMIN_LINKS.ambassador, href: `${ADMIN_LINKS.ambassador.href}?gioco=${game}` },
      ]} />
    </>
  );
}

/**
 * Le impostazioni proprie di ogni gioco. Un gioco nuovo (un GameId in più) non compila
 * finché non ha la sua riga qui: è il posto dove mettere le sue.
 */
const BLOCKS: Record<GameId, () => Promise<ReactNode>> = {
  fantaventi: async () => {
    const [hidden, reminder, alerts] = await Promise.all([
      readHiddenGames(),
      attempt("promemoria formazioni", previewLineupReminder()),
      attempt("avvisi di partita", loadAutoAlerts()),
    ]);
    return (
      <>
        <GameSettings game="fantaventi" hidden={hidden} />
        <div className="db gd adm">
          <AutoAlertsPanel reminder={reminder} alerts={alerts} />
        </div>
        <LinkRows rows={[ADMIN_LINKS.rules, ADMIN_LINKS.votes, PLAYERS, READS]} />
      </>
    );
  },
  survivor: () => survivorBlocks("survivor", "serie-a"),
  lms: () => survivorBlocks("lms", "premier"),
  "player-survivor": async () => {
    const hidden = await readHiddenGames();
    return (
      <>
        <h2 className="sa-cap">Il gioco</h2>
        <GameSettings game="player-survivor" hidden={hidden} />
        <LinkRows rows={[PLAYERS, READS]} />
      </>
    );
  },
};

export function gameSettingsBlocks(game: GameId) {
  return BLOCKS[game]();
}
