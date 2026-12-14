import { AdminGame } from "@/components/survivor/AdminPages";

export default async function AdminSurvivorPage({ searchParams }: { searchParams: Promise<{ scheda?: string }> }) {
  return <AdminGame competition="serie-a" tab={(await searchParams).scheda} />;
}
