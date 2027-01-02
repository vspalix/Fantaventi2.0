import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { translator } from "@/lib/i18n/language";
import { getLanguage } from "@/lib/server/language";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { gameRegulationMarkdown } from "@/lib/survivor/regulation";

export async function GameRegulationPage({ competition }: { competition: Competition }) {
  const language = await getLanguage();
  const t = translator(language);
  const game = COMPETITIONS[competition];
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">{t(`Regolamento ${game.name}`, `${game.name} rules`)}</h1>
        <p className="small muted"><Link href={game.path}>{t("Torna al gioco", "Back to the game")}</Link></p>
      </header>
      <RegulationReader markdown={gameRegulationMarkdown(competition, language)} />
    </section>
  );
}
