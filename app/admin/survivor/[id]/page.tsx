import { AdminGame } from "@/components/survivor/AdminPages";

export default async function AdminSurvivorTournamentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ scheda?: string }> }) {
  const [{ id }, { scheda }] = await Promise.all([params, searchParams]);
  return <AdminGame competition="serie-a" id={id} tab={scheda} />;
}
