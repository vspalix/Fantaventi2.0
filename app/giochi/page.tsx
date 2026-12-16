import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GameChooser } from "@/components/games/GameChooser";
import { GAME_HOMES } from "@/lib/games";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { reportError } from "@/lib/server/error-report";
import { getSessionUser } from "@/lib/server/session";
import { readEntryStatus } from "@/lib/server/survivor/entry-status";

export const metadata: Metadata = { title: "Scegli il gioco" };

export default async function GamesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/accesso");
  const [brand, games, entry] = await Promise.all([
    readBrand(),
    gamesFor(user.id),
    readEntryStatus().catch(async (error: unknown) => {
      await reportError("Scegli il gioco: iscrizioni aperte", error);
      return null;
    }),
  ]);
  // Un solo gioco visibile: non c'è nulla da scegliere.
  if (games.visible.length === 1 && games.hidden.length === 0) redirect(GAME_HOMES[games.visible[0]]);
  return (
    <div className="stack">
      <h1 className="section-title">Scegli il gioco</h1>
      {games.visible.length > 0
        ? <GameChooser fantaventiLogo={brand.logoUrl || "/icons/fantaventi.png"} visible={games.visible} hidden={games.hidden} entry={entry} />
        : <p className="card">Al momento non ci sono giochi aperti. Torna a trovarci presto.</p>}
      <Link className="card games-account" href="/account">
        <strong>Il tuo account</strong>
        <small>Notifiche, password, nome pubblico ed esci. Vale per tutti i giochi.</small>
      </Link>
    </div>
  );
}
