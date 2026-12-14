"use client";

import type { ReactNode } from "react";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { gameFaqMarkdown } from "@/lib/faq";
import type { Competition } from "@/lib/survivor/competition";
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

/** Le tre sezioni che si aprono in fondo alla Home: regole in breve, regolamento e domande. */
export function GameInfo({ competition }: { competition: Competition }) {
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
