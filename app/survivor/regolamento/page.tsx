import type { Metadata } from "next";
import { GameRegulationPage } from "@/components/games/GameRegulationPage";
import { getT } from "@/lib/server/language";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Regolamento · Survivor", "Rules · Survivor") };
}

export default function SurvivorRegulationPage() {
  return <GameRegulationPage competition="serie-a" />;
}
