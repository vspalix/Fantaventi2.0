import { DEFAULT_HIDDEN, visibleGames, type GameId } from "@/lib/games";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { readHiddenGames } from "@/lib/server/platform-settings";

/**
 * I giochi di un utente. Chi gestisce la piattaforma li vede tutti, anche i nascosti (`hidden`),
 * per controllare che vadano avanti. Se le impostazioni non si leggono, si mostrano tutti tranne
 * quelli che nascono nascosti: meglio un gioco in più che un sito che non si apre.
 */
export async function gamesFor(userId: string): Promise<{ visible: GameId[]; hidden: GameId[]; superAdmin: boolean }> {
  const [hidden, superAdmin] = await Promise.all([
    readHiddenGames().catch(() => [...DEFAULT_HIDDEN] as GameId[]),
    isSuperAdmin(userId).catch(() => false),
  ]);
  return { visible: visibleGames(hidden, superAdmin), hidden: superAdmin ? hidden : [], superAdmin };
}
