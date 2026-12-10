import { AdminTournament } from "@/components/survivor/AdminPages";

export default async function AdminLastManStandingTournamentPage({ params }: { params: Promise<{ id: string }> }) {
  return <AdminTournament competition="premier" id={(await params).id} />;
}
