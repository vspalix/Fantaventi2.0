import type { Metadata } from "next";
import { socialPreview } from "@/lib/social";
import { PlayerPage } from "@/components/survivor/PlayerPage";

const PITCH = "Il gioco a eliminazione sulla Premier League. Coming soon.";

export const metadata: Metadata = {
  title: "Last Man Standing",
  description: PITCH,
  openGraph: socialPreview("Last Man Standing · Kickoff Community", PITCH),
};

export default async function LastManStandingPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  return <PlayerPage competition="premier" wanted={(await searchParams).torneo ?? null} />;
}
