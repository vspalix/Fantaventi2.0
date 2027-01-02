"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useLanguage, useT } from "@/components/i18n/LanguageProvider";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { gameFaqMarkdown } from "@/lib/faq";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { gameRegulationMarkdown } from "@/lib/survivor/regulation";
import { FREE_REBUY_UNTIL, LAST_REBUY_TURN } from "@/lib/survivor/rules";

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="card sv-rules">
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** Il tasto in fondo alla Home che porta alla pagina di regolamento e domande. */
export function GameInfoLink({ competition }: { competition: Competition }) {
  const t = useT();
  return <Link className="sv-info-link" href={`${COMPETITIONS[competition].path}/info`}>{t("Regolamento e FAQ", "Rules and FAQ")}</Link>;
}

/** La pagina con le tre sezioni che si aprono: regole in breve, regolamento e domande. */
export function GameInfoPage({ competition }: { competition: Competition }) {
  const t = useT();
  return (
    <div className="stack sv">
      <Link className="sv-back" href={COMPETITIONS[competition].path}><span aria-hidden="true">‹</span> {t("Indietro", "Back")}</Link>
      <h1 className="section-title">{t("Regolamento e FAQ", "Rules and FAQ")}</h1>
      <GameInfo competition={competition} />
    </div>
  );
}
function GameInfo({ competition }: { competition: Competition }) {
  const { language, t } = useLanguage();
  return (
    <>
      <Fold title={t("Regolamento in pillole", "Rules in short")}>
        <ul>
          <li>{t("Passa solo chi vince. Pareggio o sconfitta eliminano.", "Only a win takes you through. A draw or a defeat knocks you out.")}</li>
          <li>{t("Le scelte si chiudono alla prima partita del turno. Chi non sceglie riceve in automatico la prima squadra libera in ordine alfabetico.", "Picks close at the first match of the round. If you don't pick, you automatically get the first available team in alphabetical order.")}</li>
          <li>{t("Nello stesso percorso una squadra non si riusa, finché non le hai usate tutte.", "Within the same entry you can't use a team again until you have used them all.")}</li>
          <li>{t(`Rientro: libero se esci nei turni 1-${FREE_REBUY_UNTIL}, una sola volta per percorso nei turni ${FREE_REBUY_UNTIL + 1}-${LAST_REBUY_TURN}, poi mai. Va fatto prima della chiusura successiva.`, `Re-entry: no limit if you go out in rounds 1-${FREE_REBUY_UNTIL}, only once per entry in rounds ${FREE_REBUY_UNTIL + 1}-${LAST_REBUY_TURN}, then never. You must do it before picks next close.`)}</li>
          <li>{t("Il rientro si paga: tocca «Rientra in gioco», poi «Ho pagato», e sei subito di nuovo dentro. L'organizzatore controlla dopo il pagamento.", "Re-entry has a fee: tap “Get back in”, then “I've paid”, and you're straight back in. The organiser checks the payment afterwards.")}</li>
        </ul>
      </Fold>
      <Fold title={t("Regolamento completo", "Full rules")}>
        <div className="sv-doc"><RegulationReader markdown={gameRegulationMarkdown(competition, language)} /></div>
      </Fold>
      <Fold title={t("Domande frequenti", "Frequently asked questions")}>
        <div className="sv-doc"><RegulationReader markdown={gameFaqMarkdown(competition, language)} searchLabel={t("Cerca una domanda…", "Search for a question…")} /></div>
      </Fold>
    </>
  );
}
