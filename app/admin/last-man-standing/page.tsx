import { AdminGame } from "@/components/survivor/AdminPages";

export default async function AdminLastManStandingPage({ searchParams }: { searchParams: Promise<{ scheda?: string }> }) {
  return <AdminGame competition="premier" tab={(await searchParams).scheda} />;
}
