"use client";

import { useState } from "react";
import type { PayInfo } from "@/lib/games";
import { pushToast } from "@/lib/toast";

/**
 * Come pagare: PayPal oppure bonifico. Link e coordinate le decide l'admin.
 * PayPal non permette di scegliere «Amici e familiari» da un link: lo si dice a parole.
 */
export function PayCard({ pay, title, reason }: { pay: PayInfo; title: string; reason: string }) {
  const [way, setWay] = useState<"paypal" | "bank" | null>(null);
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
        <a className="primary sv-big" href={pay.paypalUrl} target="_blank" rel="noopener noreferrer" onClick={() => setWay("paypal")}>Paga tramite PayPal</a>
        {pay.bank ? (
          <button type="button" className="ghost sv-big" aria-expanded={way === "bank"} onClick={() => setWay(way === "bank" ? null : "bank")}>Paga tramite bonifico bancario</button>
        ) : null}
      </div>
      {way === "paypal" ? <p className="muted">Su PayPal scegli <strong>Amici e familiari</strong>. Nella causale scrivi: <em>{reason}</em></p> : null}
      {way === "bank" ? (
        <>
          <div className="sv-pay-mail">
            <strong style={{ whiteSpace: "pre-line" }}>{pay.bank}</strong>
            <button type="button" className="ghost" onClick={() => void copy(pay.bank)}>{copied ? "Copiate" : "Copia"}</button>
          </div>
          <p className="muted">Nella causale scrivi: <em>{reason}</em></p>
        </>
      ) : null}
      <small className="muted">Il percorso parte quando l&apos;organizzatore conferma il pagamento.</small>
    </section>
  );
}
