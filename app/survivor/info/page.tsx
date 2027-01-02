import type { Metadata } from "next";
import { GameInfoPage } from "@/components/survivor/GameInfo";
import { getT } from "@/lib/server/language";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Regolamento e FAQ · Survivor", "Rules and FAQ · Survivor") };
}

export default function SurvivorInfoPage() {
  return <GameInfoPage competition="serie-a" />;
}
