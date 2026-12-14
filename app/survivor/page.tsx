import type { Metadata } from "next";
import { PlayerPage } from "@/components/survivor/PlayerPage";

export const metadata: Metadata = { title: "Survivor" };

export default async function SurvivorPage({ searchParams }: { searchParams: Promise<{ torneo?: string }> }) {
  return <PlayerPage competition="serie-a" wanted={(await searchParams).torneo ?? null} />;
}
