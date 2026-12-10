import { checkAdminPage } from "@/components/admin/AdminGate";
import { GamesDesk } from "@/components/admin/GamesDesk";
import { readGamePay, readHiddenGames } from "@/lib/server/platform-settings";

export default async function AdminGamesPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  const [hidden, serieA, premier] = await Promise.all([readHiddenGames(), readGamePay("serie-a"), readGamePay("premier")]);
  return (
    <section className="sa-page">
      <header className="sa-page-head">
        <h1 className="sa-title">Giochi</h1>
      </header>
      <GamesDesk initial={{ hidden, pay: { "serie-a": serieA, premier } }} />
    </section>
  );
}
