import type { Metadata } from "next";
import { PlayerPage } from "@/components/survivor/PlayerPage";

export const metadata: Metadata = { title: "Last Man Standing" };

export default async function LastManStandingPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  return <PlayerPage competition="premier" wanted={(await searchParams).torneo ?? null} />;
}
