import { checkAdminPage } from "@/components/admin/AdminGate";
import { GamesDesk } from "@/components/admin/GamesDesk";
import { readHiddenGames, readSurvivorPayEmail } from "@/lib/server/platform-settings";

export default async function AdminGamesPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  const [hidden, payEmail] = await Promise.all([readHiddenGames(), readSurvivorPayEmail()]);
  return (
    <section className="sa-page">
      <header className="sa-page-head">
        <h1 className="sa-title">Giochi</h1>
      </header>
      <GamesDesk initial={{ hidden, payEmail }} />
    </section>
  );
}
