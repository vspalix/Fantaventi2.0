import { checkAdminPage } from "@/components/admin/AdminGate";
import { Dashboard, type DashboardFilter } from "@/components/admin/Dashboard";
import { SetupNotice } from "@/components/SetupNotice";
import { ambassadorTodo } from "@/lib/admin-games";
import { GAME_IDS } from "@/lib/games";
import { publicError } from "@/lib/server/api-error";
import { loadDashboard } from "@/lib/server/admin-dashboard";
import { loadTurnGames } from "@/lib/server/admin-games";
import { loadPeople } from "@/lib/server/admin-people";
import { reportError } from "@/lib/server/error-report";
import { readHiddenGames } from "@/lib/server/platform-settings";
import { ambassadorCounts } from "@/lib/server/survivor/ambassador";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ gioco?: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;

  // Se non si leggono, la pagina si apre senza quella parte.
  const attempt = <T,>(where: string, read: Promise<T>): Promise<T | null> => read.catch(async (error: unknown) => {
    await reportError(where, error);
    return null;
  });

  try {
    const [query, data, turns, hidden, overview, ambassadors] = await Promise.all([
      searchParams,
      loadDashboard(),
      loadTurnGames(),
      readHiddenGames(),
      attempt("Admin: persone", loadPeople()),
      attempt("Admin: conteggio Ambassador", ambassadorCounts()),
    ]);
    // Manutenzione e dati non letti non sono di un gioco: stanno a parte.
    const isGeneral = (id: string) => id === "maintenance" || id === "unreadable";
    const general = data.problems.filter((item) => isGeneral(item.id));
    const ambassador = ambassadorTodo(ambassadors?.pending ?? 0);
    if (ambassador) general.push(ambassador);
    if (turns.failed) general.push({ id: "unreadable-games", tone: "warn", title: "Qualche gioco non si è caricato", detail: "Ricarica la pagina tra poco.", href: "/admin" });
    const initial: DashboardFilter = GAME_IDS.find((game) => game === query.gioco) ?? "all";
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Dashboard</h1>
          <p className="sa-muted">Stagione {data.seasonCode}</p>
        </header>
        <Dashboard
          data={{ ...data, problems: data.problems.filter((item) => !isGeneral(item.id)) }}
          games={turns.games}
          overview={overview}
          hidden={hidden}
          general={general}
          initial={initial}
        />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <h1 className="sa-title">Dashboard</h1>
        <p className="banner">{publicError("Admin: Dashboard", error).message}</p>
      </section>
    );
  }
}
