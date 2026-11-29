import { checkAdminPage } from "@/components/admin/AdminGate";
import { PlayersDesk } from "@/components/admin/PlayersDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { playerTab } from "@/lib/admin-players";
import { publicError } from "@/lib/server/api-error";
import { loadAvailabilityBoard } from "@/lib/server/availability";
import { reportIfTechnical } from "@/lib/server/error-report";
import { loadImportOptions } from "@/lib/server/import-quotations";
import { loadListone } from "@/lib/server/listone-view";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

/** Una parte che non si legge non spegne la pagina: la sua scheda dice che non è disponibile. */
const attempt = <T,>(where: string, read: Promise<T>): Promise<T | null> => read.catch((error: unknown) => {
  reportIfTechnical(`Admin: Calciatori, ${where}`, error);
  return null;
});

export default async function AdminPlayersPage({ searchParams }: { searchParams: Promise<{ scheda?: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;
  const [query, options, board] = await Promise.all([
    searchParams,
    attempt("stagioni", loadImportOptions(gate.user.id)),
    attempt("indisponibili", loadAvailabilityBoard()),
  ]);
  // Si parte dalla stagione in corso, se è tra quelle dell'admin.
  const season = options?.seasons.find((item) => item.id === options.activeSeasonId) ?? options?.seasons[0];
  const competition = options?.competitions.find((item) => item.id === season?.competitionId);
  let listone = null;
  let listError: string | null = options && !season ? "Crea prima una lega della stagione da guardare." : options ? null : "Listone non disponibile adesso.";
  if (season && competition) {
    try {
      listone = await loadListone(gate.user.id, competition.code, season.code);
    } catch (error) {
      listError = publicError("Admin: Calciatori, listone", error).message;
    }
  }
  return (
    <section className="sa-page db-page">
      <header className="sa-page-head">
        <h1 className="sa-title">Calciatori</h1>
      </header>
      <PlayersDesk
        initialTab={playerTab(query.scheda)}
        options={options}
        initialSeasonId={season?.id ?? ""}
        initialListone={listone}
        listError={listError}
        initialBoard={board}
      />
    </section>
  );
}
