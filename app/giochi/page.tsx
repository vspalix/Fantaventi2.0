import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GameChooser } from "@/components/games/GameChooser";
import { GAME_HOMES } from "@/lib/games";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { reportError } from "@/lib/server/error-report";
import { getT } from "@/lib/server/language";
import { getSessionUser } from "@/lib/server/session";
import { readEntryStatus } from "@/lib/server/survivor/entry-status";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Scegli il gioco", "Choose your game") };
}

export default async function GamesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/accesso");
  const [brand, games, entry, t] = await Promise.all([
    readBrand(),
    gamesFor(user.id),
    readEntryStatus().catch(async (error: unknown) => {
      await reportError("Scegli il gioco: iscrizioni aperte", error);
      return null;
    }),
    getT(),
  ]);
  // Un solo gioco visibile: non c'è nulla da scegliere.
  if (games.visible.length === 1 && games.hidden.length === 0) redirect(GAME_HOMES[games.visible[0]]);
  return (
    <div className="stack">
      <h1 className="section-title">{t("Scegli il gioco", "Choose your game")}</h1>
      {games.visible.length > 0
        ? <GameChooser fantaventiLogo={brand.logoUrl || "/icons/fantaventi.png"} visible={games.visible} hidden={games.hidden} entry={entry} />
        : <p className="card">{t("Al momento non ci sono giochi aperti. Torna a trovarci presto.", "There are no open games right now. Come back soon.")}</p>}
      <Link className="card games-account" href="/account">
        <strong>{t("Il tuo account", "Your account")}</strong>
        <small>{t("Notifiche, password, nome pubblico ed esci. Vale per tutti i giochi.", "Language, notifications, password, public name and sign out. Shared by all games.")}</small>
      </Link>
    </div>
  );
}
