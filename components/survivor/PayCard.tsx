"use client";

import { useState } from "react";
import { pushToast } from "@/lib/toast";

/**
 * Come pagare con PayPal. L'email la decide l'admin. PayPal non permette di scegliere «Amici e familiari»
 * da un link: lo si sceglie nell'app, quindi qui lo si dice a parole.
 */
export function PayCard({ email, title, reason }: { email: string; title: string; reason: string }) {
  const [copied, setCopied] = useState(false);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast("err", "Non riesco a copiare: selezionala a mano.");
    }
  }

  return (
    <section className="card stack sv-pay">
      <h2>{title}</h2>
      <p>
        Paga con PayPal scegliendo <strong>Amici e familiari</strong>, a questa email:
      </p>
      <div className="sv-pay-mail">
        <strong>{email}</strong>
        <button type="button" className="ghost" onClick={() => void copy(email)}>{copied ? "Copiata" : "Copia"}</button>
      </div>
      <p className="muted">Nella causale scrivi: <em>{reason}</em></p>
      <a className="primary sv-big" href="https://www.paypal.com/myaccount/transfer/homepage" target="_blank" rel="noopener noreferrer">Apri PayPal</a>
      <small className="muted">Il percorso parte quando l&apos;organizzatore conferma il pagamento.</small>
    </section>
  );
}
