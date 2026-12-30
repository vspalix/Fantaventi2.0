"use client";

import { useState } from "react";
import type { PayInfo } from "@/lib/games";
import { pushToast } from "@/lib/toast";

/**
 * Come pagare: PayPal oppure bonifico. Link e coordinate le decide l'admin.
 * PayPal non permette di scegliere «Amici e familiari» da un link: lo si dice a parole.
 */
export function PayCard({ pay, title, reason, onPaid, paying = false, rebuy = false }: {
  pay: PayInfo;
  title: string;
  /** Chi paga e per quale percorso: senza, chi incassa non sa di chi sono i soldi. */
  reason: string;
  /** Con il tasto «Ho pagato»: da quel momento si gioca, poi l'organizzatore controlla. */
  onPaid?: () => void;
  paying?: boolean;
  /** Il pagamento per rientrare: il torneo è già iniziato. */
  rebuy?: boolean;
}) {
  const [way, setWay] = useState<"bank" | null>(null);
  const [copied, setCopied] = useState(false);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast("err", "Non riesco a copiare: selezionale a mano.");
    }
  }

  return (
    <section className="card stack sv-pay">
      <h2>{title}</h2>
      <div className="sv-pay-ways">
        <a className="primary sv-big" href={pay.paypalUrl} target="_blank" rel="noopener noreferrer" >Paga tramite PayPal</a>
        {pay.bank ? (
          <button type="button" className="ghost sv-big" aria-expanded={way === "bank"} onClick={() => setWay(way === "bank" ? null : "bank")}>Paga tramite bonifico bancario</button>
        ) : null}
      </div>
      <p>Su PayPal scegli sempre <strong>«Amici e familiari»</strong>.</p>
      {way === "bank" ? (
        <>
          <div className="sv-pay-mail">
            <strong style={{ whiteSpace: "pre-line" }}>{pay.bank}</strong>
            <button type="button" className="ghost" onClick={() => void copy(pay.bank)}>{copied ? "Copiate" : "Copia"}</button>
          </div>
        </>
      ) : null}
      <p className="muted">Nel messaggio o nella causale scrivi <em>{reason}</em>: così l&apos;organizzatore sa che hai pagato tu.</p>
      {onPaid ? (
        <>
          <button type="button" className="primary sv-big" disabled={paying} onClick={onPaid}>{paying ? "Un attimo…" : "Ho pagato"}</button>
          <small className="muted">
            {rebuy ? "Premilo dopo aver pagato, prima della chiusura del prossimo turno. " : "Premilo dopo aver pagato, prima dell'inizio del torneo: dopo non si entra più. "}
            Poi scegli la squadra. L&apos;organizzatore controlla il pagamento e, se non c&apos;è, toglie il percorso.
          </small>
        </>
      ) : (
        <small className="muted">Dopo la registrazione entra nella competizione, premi «Ho pagato» prima dell&apos;inizio del torneo e scegli la squadra.</small>
      )}
    </section>
  );
}
