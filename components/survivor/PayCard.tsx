"use client";

import { useState } from "react";
import { useT } from "@/components/i18n/LanguageProvider";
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
  const t = useT();
  const [way, setWay] = useState<"bank" | null>(null);
  const [copied, setCopied] = useState(false);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast("err", t("Non riesco a copiare: selezionale a mano.", "Couldn't copy: please select the details by hand."));
    }
  }

  return (
    <section className="card stack sv-pay">
      <h2>{title}</h2>
      <div className="sv-pay-ways">
        <a className="primary sv-big" href={pay.paypalUrl} target="_blank" rel="noopener noreferrer" >{t("Paga tramite PayPal", "Pay with PayPal")}</a>
        {pay.bank ? (
          <button type="button" className="ghost sv-big" aria-expanded={way === "bank"} onClick={() => setWay(way === "bank" ? null : "bank")}>{t("Paga tramite bonifico bancario", "Pay by bank transfer")}</button>
        ) : null}
      </div>
      <p>{t("Su PayPal scegli sempre", "On PayPal always choose")} <strong>{t("«Amici e familiari»", "“Friends and family”")}</strong>.</p>
      {way === "bank" ? (
        <>
          <div className="sv-pay-mail">
            <strong style={{ whiteSpace: "pre-line" }}>{pay.bank}</strong>
            <button type="button" className="ghost" onClick={() => void copy(pay.bank)}>{copied ? t("Copiate", "Copied") : t("Copia", "Copy")}</button>
          </div>
        </>
      ) : null}
      <p className="muted">{t("Nel messaggio o nella causale scrivi", "In the message or payment reference write")} <em>{reason}</em>{t(": così l'organizzatore sa che hai pagato tu.", ": that's how the organiser knows the payment is yours.")}</p>
      {onPaid ? (
        <>
          <button type="button" className="primary sv-big" disabled={paying} onClick={onPaid}>{paying ? t("Un attimo…", "One moment…") : t("Ho pagato", "I've paid")}</button>
          <small className="muted">
            {rebuy ? t("Premilo dopo aver pagato, prima della chiusura del prossimo turno. ", "Tap it after you have paid, before the next round closes. ") : t("Premilo dopo aver pagato, prima dell'inizio del torneo: dopo non si entra più. ", "Tap it after you have paid, before the tournament starts: after that you can't join. ")}
            {t("Poi scegli la squadra. L'organizzatore controlla il pagamento e, se non c'è, toglie il percorso.", "Then pick your team. The organiser checks the payment and removes the entry if it isn't there.")}
          </small>
        </>
      ) : (
        <small className="muted">{t("Dopo la registrazione entra nella competizione, premi «Ho pagato» prima dell'inizio del torneo e scegli la squadra.", "After signing up, join the competition, tap “I've paid” before the tournament starts and pick your team.")}</small>
      )}
    </section>
  );
}
