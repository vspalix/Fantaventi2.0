"use client";

import { useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { SurvivorLogo } from "@/components/games/SurvivorLogo";
import { TeamBadge } from "@/components/TeamBadge";
import { pushToast } from "@/lib/toast";
import type { PathView, PlayerView } from "@/lib/survivor/views";

export type Screen = {
  tournaments: { id: string; name: string; isTest: boolean; finished: boolean }[];
  view: PlayerView | null;
};

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

const OUTCOME = { pending: "in attesa", won: "vinta", lost: "persa", postponed: "rinviata" } as const;

function pathState(path: PathView) {
  if (path.excluded) return "escluso";
  return path.alive ? "in piedi" : `fuori al turno ${path.eliminatedTurn}`;
}

export function SurvivorGame({ initial }: { initial: Screen }) {
  const [screen, setScreen] = useState(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** La scelta appena toccata si vede subito, mentre si salva. */
  const [pending, setPending] = useState<Record<string, string>>({});
  const turnOfRequest = useRef(0);
  const view = screen.view;

  if (!view) {
    return (
      <section className="card stack survivor-hero">
        <SurvivorLogo className="game-logo" />
        <h1>FantaSurvivor</h1>
        <p>Nessun torneo aperto in questo momento. Torna presto.</p>
      </section>
    );
  }
  const { tournament, turn } = view;
  const path = view.paths.find((item) => item.id === selected) ?? view.paths.find((item) => item.alive && !item.excluded) ?? view.paths[0] ?? null;

  async function send(body: Record<string, string>, key: string) {
    const ticket = ++turnOfRequest.current;
    setBusy(key);
    try {
      const response = await fetch("/api/survivor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tournamentId: tournament.id, ...body }),
      });
      const data = await response.json() as Screen & { error?: string };
      if (!response.ok) throw new Error(data.error || "Operazione non riuscita.");
      // Conta solo la risposta all'ultimo tocco.
      if (ticket === turnOfRequest.current) {
        setScreen(data);
        setPending({});
      }
      return true;
    } catch (error) {
      setPending({});
      pushToast("err", error instanceof Error && error.message !== "Failed to fetch" ? error.message : "Connessione assente. Riprova.");
      return false;
    } finally {
      if (ticket === turnOfRequest.current) setBusy(null);
    }
  }

  async function choose(pathId: string, clubId: string, name: string) {
    setPending((current) => ({ ...current, [pathId]: clubId }));
    if (await send({ action: "pick", pathId, clubId }, "pick")) pushToast("ok", `Scelta salvata: ${name}`);
  }

  async function share() {
    const url = `${window.location.origin}/survivor/invito/${view!.inviteCode}`;
    try {
      if (navigator.share) await navigator.share({ title: "FantaSurvivor", text: "Entra in FantaSurvivor con me", url });
      else {
        await navigator.clipboard.writeText(url);
        pushToast("ok", "Link copiato");
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") window.prompt("Copia il link", url);
    }
  }

  const chosen = path ? pending[path.id] ?? path.pick?.id ?? null : null;
  const chosenName = path ? path.choices.find((choice) => choice.id === chosen)?.name ?? path.pick?.name : null;

  return (
    <div className="stack sv">
      {screen.tournaments.length > 1 ? (
        <nav className="sv-chips" aria-label="Tornei">
          {screen.tournaments.map((item) => (
            <a key={item.id} className="chip" data-active={item.id === tournament.id} href={`/survivor?torneo=${item.id}`}>
              {item.name}{item.isTest ? " (prova)" : ""}
            </a>
          ))}
        </nav>
      ) : null}

      <section className="card sv-head">
        <SurvivorLogo className="sv-mark" />
        <div>
          <h1>{tournament.name}</h1>
          <p>
            {tournament.isTest ? "Torneo di prova · " : ""}
            {tournament.finished ? "Concluso" : turn ? `Turno ${turn.number}${turn.matchday ? ` · Giornata ${turn.matchday}` : ""}` : "In preparazione"}
          </p>
        </div>
        {tournament.prizeText ? (
          <div className="sv-prize">
            <small>Montepremi</small>
            <strong>{tournament.prizeText}</strong>
          </div>
        ) : null}
      </section>

      {tournament.finished ? (
        <section className="card stack sv-winner">
          <h2>{tournament.split ? "Montepremi diviso" : "Abbiamo un vincitore"}</h2>
          {tournament.winners.map((winner, index) => <strong key={index}>{winner.name} · {winner.label}</strong>)}
        </section>
      ) : null}

      {!view.entered && !tournament.finished ? (
        <section className="card stack">
          <h2>{view.canEnter ? "Sei dei nostri?" : "Iscrizioni chiuse"}</h2>
          <p>
            {view.canEnter
              ? "A ogni turno scegli una squadra di Serie A che non hai già usato. Vince: vai avanti. Pareggia o perde: sei fuori."
              : "Il torneo è già iniziato. Puoi seguire chi è ancora in piedi."}
          </p>
          {view.canEnter ? (
            <button type="button" className="primary sv-big" disabled={busy !== null} onClick={() => void send({ action: "enter" }, "enter")}>
              <BusyLabel pending={busy === "enter"} idle="Entra nella competizione" busy="Entro…" />
            </button>
          ) : null}
        </section>
      ) : null}

      {view.entered && view.paths.length > 0 ? (
        <>
          {view.paths.length > 1 ? (
            <div className="sv-paths" role="tablist" aria-label="I tuoi percorsi">
              {view.paths.map((item) => (
                <button key={item.id} type="button" role="tab" aria-selected={item.id === path?.id} data-out={!item.alive || item.excluded} onClick={() => setSelected(item.id)}>
                  <strong>{item.label}</strong>
                  <small>{pathState(item)}</small>
                </button>
              ))}
            </div>
          ) : null}

          {path ? (
            <section className="card stack">
              <h2>{path.label}</h2>
              <p className={path.alive && !path.excluded ? "sv-alive" : "sv-dead"}>
                {path.excluded ? "Escluso dal torneo." : path.alive ? "Sei ancora in piedi." : `Eliminato al turno ${path.eliminatedTurn}.`}
                {path.rebuyOpen ? " Puoi ancora rientrare: chiedi all'organizzatore." : ""}
              </p>

              {path.alive && !path.excluded && turn && !tournament.finished ? (
                <>
                  <p>
                    {turn.closed
                      ? chosenName ? `Scelte chiuse. La tua squadra: ${chosenName}.` : "Scelte chiuse: non hai scelto."
                      : <>
                        {chosenName ? <>Hai scelto <strong>{chosenName}</strong>. </> : <strong>Non hai ancora scelto. </strong>}
                        {turn.deadlineAt ? `Si chiude ${WHEN.format(turn.deadlineAt)}.` : "Si chiude quando lo decide l'organizzatore."}
                      </>}
                  </p>
                  {path.choices.length > 0 ? (
                    <div className="sv-clubs">
                      {path.choices.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          className="sv-club"
                          aria-pressed={choice.id === chosen}
                          disabled={choice.blocked !== null}
                          title={choice.blocked ?? undefined}
                          onClick={() => void choose(path.id, choice.id, choice.name)}
                        >
                          <TeamBadge teamName={choice.name} size={28} />
                          <span>
                            <strong>{choice.name}</strong>
                            <small>
                              {choice.blocked?.includes("già usato") ? "già usata" : choice.blocked?.includes("rinviata") ? "rinviata" : `${choice.home ? "in casa" : "fuori"} · ${choice.opponent}`}
                            </small>
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : null}

              {path.history.length > 0 ? (
                <ul className="sv-history" aria-label="Squadre già usate">
                  {path.history.map((item) => (
                    <li key={item.turn} data-outcome={item.outcome}>
                      <small>T{item.turn}</small> {item.club.short} <small>{OUTCOME[item.outcome]}</small>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}

      {view.canAddPath ? (
        <button type="button" className="ghost sv-big" disabled={busy !== null} onClick={() => void send({ action: "addPath" }, "addPath")}>
          <BusyLabel pending={busy === "addPath"} idle="Aggiungi un secondo percorso" busy="Aggiungo…" />
        </button>
      ) : null}

      {view.inviteCode ? (
        <section className="card stack">
          <h2>Un percorso in regalo</h2>
          <p>Invita un amico nuovo: se si registra dal tuo link ed entra nella competizione prima dell&apos;inizio, ricevi un percorso gratis.</p>
          <button type="button" className="primary" onClick={() => void share()}>Invita un amico</button>
        </section>
      ) : null}

      {view.standings.length > 0 ? (
        <section className="card stack">
          <h2>Chi è in piedi</h2>
          <p className="muted">
            {view.standingsTurn ? `Scelte del turno ${view.standingsTurn}.` : "Le scelte degli altri si vedono dopo la chiusura."}
          </p>
          <ul className="sv-standings">
            {view.standings.map((row) => (
              <li key={row.playerId} data-mine={row.mine} data-out={row.alive === 0}>
                <strong>{row.name}</strong>
                <span>
                  {row.paths.map((item, index) => (
                    <i key={index} data-alive={item.alive} title={`${item.label}: ${item.alive ? "in piedi" : "fuori"}`}>
                      {item.pick?.short ?? (item.alive ? "●" : "✕")}
                    </i>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <details className="card sv-rules">
        <summary>Regole</summary>
        <ul>
          <li>Passa solo chi vince. Pareggio o sconfitta eliminano.</li>
          <li>Le scelte si chiudono alla prima partita del turno. Chi non sceglie è eliminato.</li>
          <li>Nello stesso percorso una squadra non si riusa, finché non le hai usate tutte.</li>
          <li>Partita rinviata dopo la chiusura: passi, ma la squadra risulta usata.</li>
          <li>Rientro: libero se esci nei turni 1-4, una sola volta per percorso nei turni 5-7, poi mai. Va fatto prima della chiusura successiva.</li>
          <li>Quote e rientri si gestiscono con l&apos;organizzatore.</li>
        </ul>
      </details>
    </div>
  );
}
