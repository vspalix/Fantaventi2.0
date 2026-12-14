import { AdminGame } from "@/components/survivor/AdminPages";

export default async function AdminLastManStandingTournamentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ scheda?: string }> }) {
  const [{ id }, { scheda }] = await Promise.all([params, searchParams]);
  return <AdminGame competition="premier" id={id} tab={scheda} />;
}
