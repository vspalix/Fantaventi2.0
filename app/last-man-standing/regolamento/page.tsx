import type { Metadata } from "next";
import { GameRegulationPage } from "@/components/games/GameRegulationPage";

export const metadata: Metadata = { title: "Regolamento · Last Man Standing" };

export default function LastManRegulationPage() {
  return <GameRegulationPage competition="premier" />;
}
