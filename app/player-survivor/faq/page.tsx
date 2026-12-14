import type { Metadata } from "next";
import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { playerSurvivorFaqMarkdown } from "@/lib/faq";

export const metadata: Metadata = { title: "FAQ · Player Survivor" };

export default function PlayerSurvivorFaqPage() {
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">FAQ Player Survivor</h1>
        <p className="small legal-links"><Link href="/player-survivor">Torna al gioco</Link></p>
      </header>
      <RegulationReader markdown={playerSurvivorFaqMarkdown()} searchLabel="Cerca una domanda…" />
    </section>
  );
}
