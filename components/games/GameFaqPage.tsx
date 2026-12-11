import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { gameFaqMarkdown } from "@/lib/faq";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

export function GameFaqPage({ competition }: { competition: Competition }) {
  const game = COMPETITIONS[competition];
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">FAQ {game.name}</h1>
        <p className="small legal-links">
          <Link href={game.path}>Torna al gioco</Link>
          <span aria-hidden="true"> · </span>
          <Link href={`${game.path}/regolamento`}>Regolamento</Link>
        </p>
      </header>
      <RegulationReader markdown={gameFaqMarkdown(competition)} searchLabel="Cerca una domanda…" />
    </section>
  );
}
