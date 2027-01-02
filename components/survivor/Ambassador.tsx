"use client";

import { useState } from "react";
import { useT } from "@/components/i18n/LanguageProvider";
import { BusyLabel } from "@/components/BusyLabel";
import { AMBASSADOR_FEE_EUR, type AmbassadorView } from "@/lib/survivor/ambassador";

type Request = { firstName: string; lastName: string; phone: string; code: string };

/** L'invito a diventare Ambassador e il suo modulo. */
export function AmbassadorOffer({ ambassador, busy, onSend }: { ambassador: AmbassadorView; busy: boolean; onSend: (request: Request) => Promise<boolean> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Request>({ firstName: "", lastName: "", phone: "", code: "", ...ambassador.form });
  const set = (patch: Partial<Request>) => setForm((current) => ({ ...current, ...patch }));
  const complete = Object.values(form).every((value) => value.trim().length > 0);

  // La finestra sta fuori dalla scheda: dentro, la scheda successiva le passerebbe sopra.
  return (
    <>
    <section className="card stack">
      <h2>{t("Porti tanta gente?", "Can you bring lots of people?")}</h2>
      {ambassador.status === "rejected" ? <p className="muted">{t("La richiesta precedente non è stata accettata: puoi inviarne un'altra.", "Your previous request wasn't accepted: you can send another one.")}</p> : null}
      <p>{t(`Diventa Ambassador: ${AMBASSADOR_FEE_EUR} € per ogni iscritto che porti e che paga la quota. Per diventarlo non devi iscriverti né pagare.`, `Become an Ambassador: €${AMBASSADOR_FEE_EUR} for every player you bring who pays the entry fee. You don't need to join or pay yourself.`)}</p>
      <button type="button" className="ghost sv-big" onClick={() => setOpen(true)}>{t("Diventa Ambassador", "Become an Ambassador")}</button>
    </section>
      {open ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <form
            className="modal stack"
            role="dialog"
            aria-modal="true"
            aria-labelledby="amb-title"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void onSend(form).then((done) => { if (done) setOpen(false); });
            }}
          >
            <h2 id="amb-title">{t("Diventa Ambassador", "Become an Ambassador")}</h2>
            <p>{t(`Ricevi ${AMBASSADOR_FEE_EUR} € per ogni iscritto che entra col tuo codice e paga la quota.`, `You get €${AMBASSADOR_FEE_EUR} for every player who joins with your code and pays the entry fee.`)}</p>
            <label>
              {t("Nome", "First name")}
              <input type="text" value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} autoComplete="given-name" maxLength={40} required />
            </label>
            <label>
              {t("Cognome", "Last name")}
              <input type="text" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} autoComplete="family-name" maxLength={40} required />
            </label>
            <label>
              {t("Cellulare", "Mobile number")}
              <input type="tel" value={form.phone} onChange={(event) => set({ phone: event.target.value })} autoComplete="tel" inputMode="tel" maxLength={20} required />
            </label>
            <p className="small muted">{t("Nome e cellulare servono all'organizzatore per sapere chi sei.", "The organiser needs your name and mobile number to know who you are.")}</p>
            <label>
              {t("Scegli il tuo codice ambassador", "Choose your ambassador code")}
              <input type="text" value={form.code} onChange={(event) => set({ code: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} placeholder="MARCOBAR" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={20} required />
            </label>
            <p className="small muted">{t("Da 4 a 20 lettere o numeri. Dopo l'approvazione vale solo questo.", "4 to 20 letters or numbers. Once approved, only this code works.")}</p>
            <button type="submit" className="primary sv-big" disabled={busy || !complete}>
              <BusyLabel pending={busy} idle={t("Invia richiesta", "Send request")} busy={t("Invio…", "Sending…")} />
            </button>
            <button type="button" className="ghost sv-big" onClick={() => setOpen(false)}>{t("Annulla", "Cancel")}</button>
          </form>
        </div>
      ) : null}
    </>
  );
}

/** La sezione dell'Ambassador approvato (o in attesa). */
export function AmbassadorPanel({ ambassador, onShare }: { ambassador: AmbassadorView; onShare: (() => void) | null }) {
  const t = useT();
  if (ambassador.status === "pending") {
    return (
      <section className="card stack">
        <h2>Ambassador</h2>
        <p>{t("Richiesta inviata con il codice", "Request sent with the code")} <strong>{ambassador.code}</strong>. {t("Aspetta l'approvazione dell'organizzatore.", "Wait for the organiser to approve it.")}</p>
      </section>
    );
  }
  const paid = ambassador.people.filter((person) => person.paid).length;
  return (
    <section className="card stack">
      <h2>{t("I miei invitati", "People I invited")}</h2>
      <p className="sv-code">{ambassador.code}</p>
      {onShare ? <button type="button" className="primary" onClick={onShare}>{t("Invita un amico", "Invite a friend")}</button> : null}
      {ambassador.people.length === 0 ? (
        <p className="muted">{t("Ancora nessuno è entrato col tuo codice.", "Nobody has joined with your code yet.")}</p>
      ) : (
        <>
          <p><strong>{ambassador.people.length === 1 ? t("1 invitato", "1 person") : t(`${ambassador.people.length} invitati`, `${ambassador.people.length} people`)}</strong> · {paid} {t("con la quota confermata", "with the fee confirmed")}</p>
          <ul className="amb-people">
            {ambassador.people.map((person, index) => (
              <li key={index} data-paid={person.paid}>
                <span>{person.name}</span>
                <em>{person.paid ? t("Confermato", "Confirmed") : t("In attesa", "Pending")}</em>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
