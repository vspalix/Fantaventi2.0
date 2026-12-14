import type { Metadata } from "next";
import { GameFaqPage } from "@/components/games/GameFaqPage";

export const metadata: Metadata = { title: "FAQ · Last Man Standing" };

export default function LastManStandingFaqPage() {
  return <GameFaqPage competition="premier" />;
}
