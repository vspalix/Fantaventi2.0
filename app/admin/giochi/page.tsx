import { checkAdminPage } from "@/components/admin/AdminGate";
import { GamesDesk } from "@/components/admin/GamesDesk";
import { readHiddenGames, readSurvivorPay } from "@/lib/server/platform-settings";

export default async function AdminGamesPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  const [hidden, pay] = await Promise.all([readHiddenGames(), readSurvivorPay()]);
  return (
    <section className="sa-page">
      <header className="sa-page-head">
        <h1 className="sa-title">Giochi</h1>
      </header>
      <GamesDesk initial={{ hidden, pay }} />
    </section>
  );
}
