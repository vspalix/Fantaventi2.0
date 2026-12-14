import type { Metadata } from "next";
import { GameInfoPage } from "@/components/survivor/GameInfo";

export const metadata: Metadata = { title: "Regolamento e FAQ · Last Man Standing" };

export default function LastManInfoPage() {
  return <GameInfoPage competition="premier" />;
}
