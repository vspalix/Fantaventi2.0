import { PlayerPage } from "@/components/survivor/PlayerPage";

export default async function LastManStandingPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  return <PlayerPage competition="premier" wanted={(await searchParams).torneo ?? null} />;
}
