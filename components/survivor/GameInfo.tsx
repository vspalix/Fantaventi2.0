"use client";

import Link from "next/link";
import type { ReactNode } from "react";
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
  return <Link className="sv-info-link" href={`${COMPETITIONS[competition].path}/info`}>Regolamento e FAQ</Link>;
}

/** La pagina con le tre sezioni che si aprono: regole in breve, regolamento e domande. */
export function GameInfoPage({ competition }: { competition: Competition }) {
  return (
    <div className="stack sv">
      <Link className="sv-back" href={COMPETITIONS[competition].path}><span aria-hidden="true">‹</span> Indietro</Link>
      <h1 className="section-title">Regolamento e FAQ</h1>
      <GameInfo competition={competition} />
    </div>
  );
}
function GameInfo({ competition }: { competition: Competition }) {
  return (
    <>
      <Fold title="Regolamento in pillole">
        <ul>
          <li>Passa solo chi vince. Pareggio o sconfitta eliminano.</li>
          <li>Le scelte si chiudono alla prima partita del turno. Chi non sceglie riceve in automatico la prima squadra libera in ordine alfabetico.</li>
          <li>Nello stesso percorso una squadra non si riusa, finché non le hai usate tutte.</li>
          <li>Rientro: libero se esci nei turni 1-{FREE_REBUY_UNTIL}, una sola volta per percorso nei turni {FREE_REBUY_UNTIL + 1}-{LAST_REBUY_TURN}, poi mai. Va fatto prima della chiusura successiva.</li>
          <li>Il rientro si paga: tocca «Rientra in gioco», poi «Ho pagato», e sei subito di nuovo dentro. L&apos;organizzatore controlla dopo il pagamento.</li>
        </ul>
      </Fold>
      <Fold title="Regolamento full">
        <div className="sv-doc"><RegulationReader markdown={gameRegulationMarkdown(competition)} /></div>
      </Fold>
      <Fold title="FAQ per rispondere alle vostre domande">
        <div className="sv-doc"><RegulationReader markdown={gameFaqMarkdown(competition)} searchLabel="Cerca una domanda…" /></div>
      </Fold>
    </>
  );
}
