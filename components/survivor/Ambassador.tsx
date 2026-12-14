"use client";

import { useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { AMBASSADOR_FEE_EUR, type AmbassadorView } from "@/lib/survivor/ambassador";

type Request = { firstName: string; lastName: string; phone: string; code: string };

/** L'invito a diventare Ambassador e il suo modulo. */
export function AmbassadorOffer({ ambassador, busy, onSend }: { ambassador: AmbassadorView; busy: boolean; onSend: (request: Request) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Request>({ firstName: "", lastName: "", phone: "", code: "", ...ambassador.form });
  const [accepted, setAccepted] = useState(false);
  const set = (patch: Partial<Request>) => setForm((current) => ({ ...current, ...patch }));
  const complete = accepted && Object.values(form).every((value) => value.trim().length > 0);

  // La finestra sta fuori dalla scheda: dentro, la scheda successiva le passerebbe sopra.
  return (
    <>
    <section className="card stack">
      <h2>Porti tanta gente?</h2>
      {ambassador.status === "rejected" ? <p className="muted">La richiesta precedente non è stata accettata: puoi inviarne un&apos;altra.</p> : null}
      <p>Diventa Ambassador: {AMBASSADOR_FEE_EUR} € per ogni iscritto che porti e che paga la quota. Per diventarlo non devi iscriverti né pagare.</p>
      <button type="button" className="ghost sv-big" onClick={() => setOpen(true)}>Diventa Ambassador</button>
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
            <h2 id="amb-title">Diventa Ambassador</h2>
            <p>Ricevi {AMBASSADOR_FEE_EUR} € per ogni iscritto che entra col tuo codice e paga la quota. In cambio rinunci ai percorsi in regalo: conviene se pensi di portare più di 2 persone.</p>
            <label>
              Nome
              <input type="text" value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} autoComplete="given-name" maxLength={40} required />
            </label>
            <label>
              Cognome
              <input type="text" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} autoComplete="family-name" maxLength={40} required />
            </label>
            <label>
              Cellulare
              <input type="tel" value={form.phone} onChange={(event) => set({ phone: event.target.value })} autoComplete="tel" inputMode="tel" maxLength={20} required />
            </label>
            <p className="small muted">Nome e cellulare servono all&apos;organizzatore per sapere chi sei.</p>
            <label>
              Il tuo codice
              <input type="text" value={form.code} onChange={(event) => set({ code: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} placeholder="MARCOBAR" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={20} required />
            </label>
            <p className="small muted">Da 4 a 20 lettere o numeri. Dopo l&apos;approvazione vale solo questo.</p>
            <label className="check-line">
              <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
              <span>Rinuncio ai percorsi in regalo</span>
            </label>
            <button type="submit" className="primary sv-big" disabled={busy || !complete}>
              <BusyLabel pending={busy} idle="Invia richiesta" busy="Invio…" />
            </button>
            <button type="button" className="ghost sv-big" onClick={() => setOpen(false)}>Annulla</button>
          </form>
        </div>
      ) : null}
    </>
  );
}

/** La sezione dell'Ambassador approvato (o in attesa). */
export function AmbassadorPanel({ ambassador, onShare }: { ambassador: AmbassadorView; onShare: (() => void) | null }) {
  if (ambassador.status === "pending") {
    return (
      <section className="card stack">
        <h2>Ambassador</h2>
        <p>Richiesta inviata con il codice <strong>{ambassador.code}</strong>. Aspetta l&apos;approvazione dell&apos;organizzatore.</p>
      </section>
    );
  }
  const paid = ambassador.people.filter((person) => person.paid).length;
  return (
    <section className="card stack">
      <h2>I miei invitati</h2>
      <p className="sv-code">{ambassador.code}</p>
      {onShare ? <button type="button" className="primary" onClick={onShare}>Invita un amico</button> : null}
      {ambassador.people.length === 0 ? (
        <p className="muted">Ancora nessuno è entrato col tuo codice.</p>
      ) : (
        <>
          <p><strong>{ambassador.people.length === 1 ? "1 invitato" : `${ambassador.people.length} invitati`}</strong> · {paid} con la quota confermata</p>
          <ul className="amb-people">
            {ambassador.people.map((person, index) => (
              <li key={index} data-paid={person.paid}>
                <span>{person.name}</span>
                <em>{person.paid ? "Confermato" : "In attesa"}</em>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
