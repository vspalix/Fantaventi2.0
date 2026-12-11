import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { gameRegulationMarkdown } from "@/lib/survivor/regulation";

export function GameRegulationPage({ competition }: { competition: Competition }) {
  const game = COMPETITIONS[competition];
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">Regolamento {game.name}</h1>
        <p className="small muted"><Link href={game.path}>Torna al gioco</Link></p>
      </header>
      <RegulationReader markdown={gameRegulationMarkdown(competition)} />
    </section>
  );
}
