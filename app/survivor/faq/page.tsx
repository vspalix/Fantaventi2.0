import type { Metadata } from "next";
import { GameFaqPage } from "@/components/games/GameFaqPage";

export const metadata: Metadata = { title: "FAQ · Survivor" };

export default function SurvivorFaqPage() {
  return <GameFaqPage competition="serie-a" />;
}
