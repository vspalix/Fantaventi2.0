"use client";

import { useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { GAME_IDS, GAME_NAMES, type GameId } from "@/lib/games";

type State = { hidden: GameId[]; payEmail: string };

/** Quali giochi vedono gli utenti, e dove arrivano i pagamenti di FantaSurvivor. */
export function GamesDesk({ initial }: { initial: State }) {
  const [state, setState] = useState(initial);
  const [email, setEmail] = useState(initial.payEmail);
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useSave();

  async function save(body: Partial<State>, done: string) {
    setError(null);
    try {
      await run(async () => {
        setState(await request<State>("/api/admin/games", json(body)));
        return done;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Non salvato.");
    }
  }

  return (
    <div className="stack">
      {error ? <p className="gd-message" data-tone="bad" role="alert">{error}</p> : null}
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
      <section className="sa-card db-panel" aria-label="Pagamento FantaSurvivor">
        <label className="adm-field">
          <span>Email PayPal che riceve le quote di FantaSurvivor</span>
          <input type="email" inputMode="email" autoComplete="off" value={email} placeholder="nome@esempio.it" onChange={(event) => setEmail(event.target.value)} />
        </label>
        <small className="muted">Si mostra alla registrazione e nel tasto «Rientra in gioco». Lasciala vuota per non mostrare il pagamento.</small>
        {email.trim().toLowerCase() !== state.payEmail ? (
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save({ payEmail: email }, "Email salvata.")}>Salva l&apos;email</button>
        ) : null}
      </section>
    </div>
  );
}
