import type { Metadata } from "next";
import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { playerSurvivorRegulationMarkdown } from "@/lib/player-survivor/regulation";

export const metadata: Metadata = { title: "Regolamento · Player Survivor" };

export default function PlayerSurvivorRegulationPage() {
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">Regolamento Player Survivor</h1>
        <p className="small muted"><Link href="/player-survivor">Torna al gioco</Link></p>
      </header>
      <RegulationReader markdown={playerSurvivorRegulationMarkdown()} />
    </section>
  );
}
