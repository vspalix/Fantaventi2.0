import { AdminTournament } from "@/components/survivor/AdminPages";

export default async function AdminSurvivorTournamentPage({ params }: { params: Promise<{ id: string }> }) {
  return <AdminTournament competition="serie-a" id={(await params).id} />;
}
