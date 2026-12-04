import Link from "next/link";
import { redirect } from "next/navigation";
import { GameChooser } from "@/components/games/GameChooser";
import { readBrand } from "@/lib/server/brand";
import { getSessionUser } from "@/lib/server/session";

export default async function GamesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/accesso");
  const brand = await readBrand();
  return (
    <div className="stack">
      <h1 className="section-title">Scegli il gioco</h1>
      <GameChooser fantaventiLogo={brand.logoUrl || "/icons/icon-192.png"} />
      <Link className="card games-account" href="/account">
        <strong>Il tuo account</strong>
        <small>Notifiche, password, nome pubblico ed esci. Vale per tutti i giochi.</small>
      </Link>
    </div>
  );
}
