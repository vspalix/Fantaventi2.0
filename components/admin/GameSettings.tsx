"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { DEFAULT_PAYPAL_URL, GAME_NAMES, type GameId, type PayInfo } from "@/lib/games";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

type State = { hidden: GameId[]; pay: Record<Competition, PayInfo>; telegram: string; fee: Record<Competition, number | null> };
type Change = { hidden?: GameId[]; game?: Competition; paypalUrl?: string; bank?: string; telegramUrl?: string; fee?: string };
type Save = (body: Change, done: string) => Promise<void>;

/**
 * Le impostazioni di un gioco solo: se gli utenti lo vedono e, per Survivor e Last Man Standing,
 * come si paga. Ogni gioco ha le sue: cambiarne uno non tocca gli altri.
 */
export function GameSettings({ game, hidden: initialHidden, competition, pay: initialPay, fee = null }: {
  game: GameId;
  hidden: GameId[];
  competition?: Competition;
  pay?: PayInfo;
  fee?: number | null;
}) {
  const [hidden, setHidden] = useState(initialHidden);
  const [pay, setPay] = useState(initialPay);
  const { pending, run } = useSave();
  const visible = !hidden.includes(game);

  async function save(body: Change, done: string) {
    await run(async () => {
      const next = await request<State>("/api/admin/games", json(body));
      setHidden(next.hidden);
      if (competition) setPay(next.pay[competition]);
      return done;
    });
  }

  async function toggle(next: boolean) {
    const question = next ? `Mostrare ${GAME_NAMES[game]} agli utenti?` : `Nascondere ${GAME_NAMES[game]} agli utenti? Calcoli e letture continuano, ma loro non lo vedono più.`;
    if (!window.confirm(question)) return;
    await run(async () => {
      // L'elenco si rilegge adesso: un altro gioco può essere cambiato nel frattempo.
      const current = await request<State>("/api/admin/games");
      const others = current.hidden.filter((item) => item !== game);
      const saved = await request<State>("/api/admin/games", json({ hidden: next ? others : [...others, game] }));
      setHidden(saved.hidden);
      return next ? "Gioco visibile." : "Gioco nascosto.";
    });
  }

  return (
    <div className="stack">
      <section className="sa-card db-panel" aria-label="Visibilità">
        <div className="adm-row">
          <span className="gd-teams">
            <strong>Visibile agli utenti</strong>
            <small>{visible ? "Lo vedono tutti" : "Nascosto agli utenti: tu lo vedi e continua a girare in sottofondo"}</small>
          </span>
          <Switch label={`${GAME_NAMES[game]} visibile agli utenti`} checked={visible} disabled={pending} onChange={(next) => void toggle(next)} />
        </div>
      </section>
      {competition && pay ? (
        <>
          <FeeForm competition={competition} fee={fee} pending={pending} save={save} />
          <PayForm competition={competition} pay={pay} pending={pending} save={save} />
        </>
      ) : null}
    </div>
  );
}

/** Il link del gruppo Telegram, uguale per tutti i giochi. */
export function TelegramForm({ link: initial }: { link: string }) {
  const [link, setLink] = useState(initial);
  const [text, setText] = useState(initial);
  const { pending, run } = useSave();

  async function save() {
    await run(async () => {
      const next = await request<State>("/api/admin/games", json({ telegramUrl: text }));
      // Il campo mostra il link ripulito dal server.
      setLink(next.telegram);
      setText(next.telegram);
      return "Gruppo Telegram salvato.";
    });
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
        <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save()}>Salva il link</button>
      ) : null}
    </section>
  );
}

/** Quanto costa una vita (e un rientro): serve ai conti di «quanto ha speso» nel pannello. */
function FeeForm({ competition, fee, pending, save }: { competition: Competition; fee: number | null; pending: boolean; save: Save }) {
  const router = useRouter();
  const [text, setText] = useState(fee === null ? "" : String(fee).replace(".", ","));
  const [stored, setStored] = useState(text);
  return (
    <section className="sa-card db-panel" aria-label="Quota">
      <label className="adm-field">
        <span>Quota di iscrizione in euro (vale anche per un rientro)</span>
        <input inputMode="decimal" autoComplete="off" value={text} placeholder="Es. 10" onChange={(event) => setText(event.target.value)} />
      </label>
      {text.trim() !== stored ? (
        <button
          className="sa-btn sa-btn-gold"
          type="button"
          disabled={pending}
          onClick={() => void save({ game: competition, fee: text }, "Quota salvata.").then(() => { setStored(text.trim()); router.refresh(); })}
        >
          Salva la quota
        </button>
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
    <details className="sa-card sa-fold" aria-label={`Pagamento ${name}`}>
      <summary>Pagamento {name}</summary>
      <div className="db-panel">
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
      </div>
    </details>
  );
}
