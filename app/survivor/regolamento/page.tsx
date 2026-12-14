import type { Metadata } from "next";
import { GameRegulationPage } from "@/components/games/GameRegulationPage";

export const metadata: Metadata = { title: "Regolamento · Survivor" };

export default function SurvivorRegulationPage() {
  return <GameRegulationPage competition="serie-a" />;
}
