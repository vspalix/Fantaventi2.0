import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { gameFaqMarkdown } from "@/lib/faq";
import { translator } from "@/lib/i18n/language";
import { getLanguage } from "@/lib/server/language";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

export async function GameFaqPage({ competition }: { competition: Competition }) {
  const language = await getLanguage();
  const t = translator(language);
  const game = COMPETITIONS[competition];
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">FAQ {game.name}</h1>
        <p className="small legal-links">
          <Link href={game.path}>{t("Torna al gioco", "Back to the game")}</Link>
          <span aria-hidden="true"> · </span>
          <Link href={`${game.path}/regolamento`}>{t("Regolamento", "Rules")}</Link>
        </p>
      </header>
      <RegulationReader markdown={gameFaqMarkdown(competition, language)} searchLabel={t("Cerca una domanda…", "Search for a question…")} />
    </section>
  );
}
