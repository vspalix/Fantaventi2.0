"use client";

import { useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { DEFAULT_PAYPAL_URL, GAME_IDS, GAME_NAMES, type GameId, type PayInfo } from "@/lib/games";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

type State = { hidden: GameId[]; pay: Record<Competition, PayInfo>; telegram: string };
type Change = { hidden?: GameId[]; game?: Competition; paypalUrl?: string; bank?: string; telegramUrl?: string };
type Save = (body: Change, done: string) => Promise<void>;

/** Quali giochi vedono gli utenti, e come si pagano FantaSurvivor e Last Man Standing: un conto per ciascuno. */
export function GamesDesk({ initial }: { initial: State }) {
  const [state, setState] = useState(initial);
  const { pending, run } = useSave();

  async function save(body: Change, done: string) {
    await run(async () => {
      const next = await request<State>("/api/admin/games", json(body));
      setState(next);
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
      {(["serie-a", "premier"] as const).map((competition) => (
        <PayForm key={competition} competition={competition} pay={state.pay[competition]} pending={pending} save={save} />
      ))}
      <TelegramForm link={state.telegram} pending={pending} save={save} />
    </div>
  );
}

function TelegramForm({ link, pending, save }: { link: string; pending: boolean; save: Save }) {
  const [text, setText] = useState(link);
  // Dopo un salvataggio il campo mostra il link ripulito dal server.
  const [saved, setSaved] = useState(link);
  if (saved !== link) {
    setText(link);
    setSaved(link);
  }

  return (
    <section className="sa-card db-panel" aria-label="Gruppo Telegram">
      <h2>Gruppo Telegram</h2>
      <label className="adm-field">
        <span>Link d&apos;invito del gruppo</span>
        <input type="url" inputMode="url" autoComplete="off" value={text} placeholder="https://t.me/+..." onChange={(event) => setText(event.target.value)} />
      </label>
      <small className="muted">Con il link, gli iscritti vedono il tasto Telegram finché non lo toccano. Lasciandolo vuoto sparisce per tutti.</small>
      {text.trim() !== link ? (
        <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save({ telegramUrl: text }, "Gruppo Telegram salvato.")}>Salva il link</button>
      ) : null}
    </section>
  );
}

function PayForm({ competition, pay, pending, save }: { competition: Competition; pay: PayInfo; pending: boolean; save: Save }) {
  const [link, setLink] = useState(pay.paypalUrl);
  const [bank, setBank] = useState(pay.bank);
  const { name } = COMPETITIONS[competition];

  // Dopo un salvataggio il campo mostra il valore ripulito dal server; l'altro, se è a metà, resta com'è.
  const [saved, setSaved] = useState(pay);
  if (saved.paypalUrl !== pay.paypalUrl || saved.bank !== pay.bank) {
    if (saved.paypalUrl !== pay.paypalUrl) setLink(pay.paypalUrl);
    if (saved.bank !== pay.bank) setBank(pay.bank);
    setSaved(pay);
  }

  return (
    <section className="sa-card db-panel" aria-label={`Pagamento ${name}`}>
      <h2>Pagamento {name}</h2>
      <label className="adm-field">
        <span>Link di «Paga tramite PayPal»</span>
        <input type="url" inputMode="url" autoComplete="off" value={link} placeholder={DEFAULT_PAYPAL_URL} onChange={(event) => setLink(event.target.value)} />
      </label>
      <small className="muted">Deve iniziare con https://. Lasciandolo vuoto torna l&apos;invio di denaro di PayPal.</small>
      {link.trim() !== pay.paypalUrl ? (
        <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save({ game: competition, paypalUrl: link }, `Link di ${name} salvato.`)}>Salva il link</button>
      ) : null}
      <label className="adm-field">
        <span>Coordinate per «Paga tramite bonifico bancario»</span>
        <textarea rows={4} value={bank} placeholder={"Intestatario\nIBAN\nBanca"} onChange={(event) => setBank(event.target.value)} />
      </label>
      <small className="muted">Una riga per dato. Vuote, il bonifico non compare tra le scelte.</small>
      {bank.trim() !== pay.bank ? (
        <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save({ game: competition, bank }, `Coordinate di ${name} salvate.`)}>Salva le coordinate</button>
      ) : null}
    </section>
  );
}
