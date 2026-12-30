import type { Metadata } from "next";
import { SITE_PITCH, socialPreview } from "@/lib/social";
import { PlayerPage } from "@/components/survivor/PlayerPage";

export const metadata: Metadata = {
  title: "Survivor",
  description: SITE_PITCH,
  openGraph: socialPreview("Survivor · Kickoff Community", SITE_PITCH),
};

export default async function SurvivorPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  return <PlayerPage competition="serie-a" wanted={(await searchParams).torneo ?? null} />;
}
