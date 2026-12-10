"use client";

import { useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { DEFAULT_PAYPAL_URL, GAME_IDS, GAME_NAMES, type GameId, type PayInfo } from "@/lib/games";

type State = { hidden: GameId[]; pay: PayInfo };

/** Quali giochi vedono gli utenti, e come si pagano FantaSurvivor e Last Man Standing. */
export function GamesDesk({ initial }: { initial: State }) {
  const [state, setState] = useState(initial);
  const [link, setLink] = useState(initial.pay.paypalUrl);
  const [bank, setBank] = useState(initial.pay.bank);
  const { pending, run } = useSave();

  async function save(body: { hidden?: GameId[]; paypalUrl?: string; bank?: string }, done: string) {
    await run(async () => {
      const next = await request<State>("/api/admin/games", json(body));
      setState(next);
      setLink(next.pay.paypalUrl);
      setBank(next.pay.bank);
      return done;
    });
  }

  return (
    <div className="stack">
      <section className="sa-card db-panel" aria-label="Giochi visibili">
        {GAME_IDS.map((game) => {
          const visible = !state.hidden.includes(game);
          return (
            <div className="adm-row" key={game}>
              <span className="gd-teams">
                <strong>{GAME_NAMES[game]}</strong>
                <small>{visible ? "Lo vedono tutti" : "Nascosto agli utenti: tu lo vedi e continua a girare in sottofondo"}</small>
              </span>
              <Switch
                label={`${GAME_NAMES[game]} visibile agli utenti`}
                checked={visible}
                disabled={pending}
                onChange={(next) => {
                  const hidden = next ? state.hidden.filter((item) => item !== game) : [...state.hidden, game];
                  const question = next ? `Mostrare ${GAME_NAMES[game]} agli utenti?` : `Nascondere ${GAME_NAMES[game]} agli utenti? Calcoli e letture continuano, ma loro non lo vedono più.`;
                  if (window.confirm(question)) void save({ hidden }, next ? "Gioco visibile." : "Gioco nascosto.");
                }}
              />
            </div>
          );
        })}
      </section>
      <section className="sa-card db-panel" aria-label="Pagamento FantaSurvivor e Last Man Standing">
        <h2>Pagamento FantaSurvivor e Last Man Standing</h2>
        <label className="adm-field">
          <span>Link di «Paga tramite PayPal»</span>
          <input type="url" inputMode="url" autoComplete="off" value={link} placeholder={DEFAULT_PAYPAL_URL} onChange={(event) => setLink(event.target.value)} />
        </label>
        <small className="muted">Deve iniziare con https://. Lasciandolo vuoto torna l&apos;invio di denaro di PayPal.</small>
        {link.trim() !== state.pay.paypalUrl ? (
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save({ paypalUrl: link }, "Link salvato.")}>Salva il link</button>
        ) : null}
        <label className="adm-field">
          <span>Coordinate per «Paga tramite bonifico bancario»</span>
          <textarea rows={4} value={bank} placeholder={"Intestatario\nIBAN\nBanca"} onChange={(event) => setBank(event.target.value)} />
        </label>
        <small className="muted">Una riga per dato. Vuote, il bonifico non compare tra le scelte.</small>
        {bank.trim() !== state.pay.bank ? (
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save({ bank }, "Coordinate salvate.")}>Salva le coordinate</button>
        ) : null}
      </section>
    </div>
  );
}
