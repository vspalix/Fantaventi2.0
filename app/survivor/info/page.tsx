import type { Metadata } from "next";
import { GameInfoPage } from "@/components/survivor/GameInfo";

export const metadata: Metadata = { title: "Regolamento e FAQ · Survivor" };

export default function SurvivorInfoPage() {
  return <GameInfoPage competition="serie-a" />;
}
