import Link from "next/link";
import { redirect } from "next/navigation";
import { GameChooser } from "@/components/games/GameChooser";
import { GAME_HOMES } from "@/lib/games";
import { readBrand } from "@/lib/server/brand";
import { gamesFor } from "@/lib/server/games-access";
import { getSessionUser } from "@/lib/server/session";

export default async function GamesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/accesso");
  const [brand, games] = await Promise.all([readBrand(), gamesFor(user.id)]);
  // Un solo gioco visibile: non c'è nulla da scegliere.
  if (games.visible.length === 1 && games.hidden.length === 0) redirect(GAME_HOMES[games.visible[0]]);
  return (
    <div className="stack">
      <h1 className="section-title">Scegli il gioco</h1>
      {games.visible.length > 0
        ? <GameChooser fantaventiLogo={brand.logoUrl || "/icons/icon-192.png"} visible={games.visible} hidden={games.hidden} playerSurvivor={games.superAdmin} />
        : <p className="card">Al momento non ci sono giochi aperti. Torna a trovarci presto.</p>}
      <Link className="card games-account" href="/account">
        <strong>Il tuo account</strong>
        <small>Notifiche, password, nome pubblico ed esci. Vale per tutti i giochi.</small>
      </Link>
    </div>
  );
}
