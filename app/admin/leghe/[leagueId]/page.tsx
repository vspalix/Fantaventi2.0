import Link from "next/link";
import { notFound } from "next/navigation";
import { checkAdminPage } from "@/components/admin/AdminGate";
import { LeagueDesk } from "@/components/admin/LeagueDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { loadLeaguePage } from "@/lib/server/admin-leagues";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function AdminLeaguePage({ params }: { params: Promise<{ leagueId: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;
  const { leagueId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(leagueId)) notFound();

  let league;
  try {
    league = await loadLeaguePage(leagueId);
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <Link href="/admin/leghe" className="adl-back">‹ Leghe</Link>
        <p className="banner">{publicError("Admin: scheda lega", error).message}</p>
      </section>
    );
  }
  if (!league) notFound();
  // La chiave riparte da zero passando da una lega all'altra.
  return <LeagueDesk key={league.id} initial={league} />;
}
