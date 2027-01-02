"use client";

import { useEffect, useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { Countdown } from "@/components/survivor/Countdown";
import { GameInfoLink } from "@/components/survivor/GameInfo";
import { Skull, SurvivorTotals, TurnPicks } from "@/components/survivor/SurvivorBoard";
import { fetchBoard, SurvivorSerieA, SurvivorTurns } from "@/components/survivor/SurvivorSections";
import { SurvivorPlayers } from "@/components/survivor/SurvivorPlayers";
import { SurvivorStats } from "@/components/survivor/SurvivorStats";
import { PayCard } from "@/components/survivor/PayCard";
import { PronosticoCard } from "@/components/survivor/PronosticoCard";
import { AmbassadorOffer, AmbassadorPanel } from "@/components/survivor/Ambassador";
import { MatchDays } from "@/components/serie-a/MatchDays";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import { requestErrorText } from "@/lib/request-error";
import { pushToast } from "@/lib/toast";
import type { PayInfo } from "@/lib/games";
import type { PronosticoScreen } from "@/lib/server/pronostico";
import type { Board } from "@/lib/survivor/board";
import { shouldOffer } from "@/lib/pronostico";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { friendHref } from "@/lib/survivor/invite";
import { LAST_REBUY_TURN } from "@/lib/survivor/rules";
import { untilText } from "@/lib/survivor/when";
import type { PathView, PlayerView } from "@/lib/survivor/views";
import type { AmbassadorView } from "@/lib/survivor/ambassador";

export type Screen = {
  /** Il campionato del gioco a schermo; assente = Serie A. */
  competition?: Competition;
  /** Come si paga; assente = pagamento non disponibile. */
  pay?: PayInfo | null;
  tournaments: { id: string; name: string; isTest: boolean; finished: boolean }[];
  view: PlayerView | null;
  /** Null o assente: niente Ambassador da mostrare. */
  ambassador?: AmbassadorView | null;
};

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

const OUTCOME = { pending: "in attesa", won: "vinta", lost: "persa", postponed: "rinviata" } as const;

function pathState(path: PathView) {
  if (path.excluded) return "escluso";
  if (path.missed) return "fuori: non confermato in tempo";
  if (path.unclaimed) return "da pagare";
  return path.alive ? "in gioco" : `fuori al turno ${path.eliminatedTurn}`;
}

const REFRESH_MS = 60_000;

const TABS = [
  { id: "home", label: "Home", icon: "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" },
  { id: "turni", label: "Giornate", icon: "M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01" },
  { id: "giocatori", label: "Giocatori", icon: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.5a3 3 0 0 1 0 5.5M18 14.5c1.8.8 3 2.8 3 5.5" },
  { id: "statistiche", label: "Strategia", icon: "M5 20v-7M12 20V4M19 20v-11M3 20h18" },
  { id: "campionato", label: "Campionato", icon: "M4 6.5h16V20H4zM8 4v4M16 4v4M4 11h16" },
] as const;

type Tab = (typeof TABS)[number]["id"];

export function SurvivorGame({ initial, pronostico, venue = null, invited = null }: { initial: Screen; pronostico: PronosticoScreen | null; venue?: { name: string; code: string } | null; invited?: string | null }) {
  const [screen, setScreen] = useState(initial);
  const [bonus, setGuess] = useState(pronostico);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Chi arriva dal link di un amico o dal QR di un locale trova il codice già scritto, e può cambiarlo.
  const [code, setCode] = useState(invited ?? venue?.code ?? "");
  /** La scelta appena toccata si vede subito, mentre si salva. */
  const [pending, setPending] = useState<Record<string, string>>({});
  const turnOfRequest = useRef(0);
  /** La squadra toccata, in attesa di conferma. */
  const [asking, setAsking] = useState<{ pathId: string; clubId: string; name: string; previous: string | null } | null>(null);
  /** Squadra salvata ma gioco bonus senza risposta: glielo si propone. */
  const [offering, setOffering] = useState(false);
  /** L'ultimo tabellone riletto in diretta, se più nuovo della schermata. */
  const [fresh, setFresh] = useState<{ id: string; board: Board } | null>(null);
  const view = screen.view;
  const competition = screen.competition ?? "serie-a";
  const game = COMPETITIONS[competition];
  const [tab, setTab] = useState<Tab>("home");
  /** Il percorso per cui si sta guardando il pagamento del rientro. */
  const [rebuyFor, setRebuyFor] = useState<string | null>(null);

  // Mentre si gioca il tabellone si rilegge da solo.
  const liveId = view?.board.round?.live ? view.tournament.id : null;
  useEffect(() => {
    if (!liveId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      // Un giro saltato non è un errore da mostrare: si riprova al prossimo.
      fetchBoard(liveId, null).then((board) => setFresh({ id: liveId, board })).catch(() => {});
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [liveId]);

  // Appena si preme «Ho pagato» il gioco bonus si apre, senza ricaricare la pagina.
  const justJoined = Boolean(view && !view.tournament.isTest && view.paths.some((item) => !item.unclaimed && !item.excluded));
  const guess = bonus && !bonus.member && justJoined ? { ...bonus, member: true } : bonus;
  const guessCard = guess ? <PronosticoCard item={guess} onChange={setGuess} /> : null;

  if (!view) {
    return (
      <div className="stack">
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <p>Nessun torneo aperto in questo momento. Torna presto.</p>
      </section>
      {guessCard}
      <GameInfoLink competition={competition} />
      </div>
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
        setFresh(null);
      }
      return data;
    } catch (error) {
      setPending({});
      pushToast("err", requestErrorText(error));
      return null;
    } finally {
      if (ticket === turnOfRequest.current) setBusy(null);
    }
  }

  async function choose(pathId: string, clubId: string, name: string) {
    setAsking(null);
    setPending((current) => ({ ...current, [pathId]: clubId }));
    if (!await send({ action: "pick", pathId, clubId }, "pick")) return;
    pushToast("ok", `Scelta salvata: ${name}`);
    if (shouldOffer(guess, Date.now())) setOffering(true);
  }

  /** Il percorso nuovo si apre subito, accanto agli altri. */
  async function addPath() {
    const before = new Set(view!.paths.map((item) => item.id));
    const data = await send({ action: "addPath" }, "addPath");
    const added = data?.view?.paths.find((item) => !before.has(item.id));
    if (!added) return;
    setSelected(added.id);
    pushToast("ok", `${added.label} aggiunto`);
  }

  async function share() {
    // Il link porta già il codice; scritto nel messaggio resta per chi apre il sito da un'altra parte.
    const url = `${window.location.origin}${friendHref(competition, view!.inviteCode!)}`;
    const text = `Entra in ${game.name} con me. Apri il link: il mio codice ${view!.inviteCode} è già dentro.`;
    try {
      if (navigator.share) await navigator.share({ title: game.name, text, url });
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        pushToast("ok", "Invito copiato");
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") window.prompt("Copia l'invito", `${text} ${url}`);
    }
  }

  const latest = fresh?.id === tournament.id ? fresh.board : view.board;
  const ambassador = screen.ambassador ?? null;
  // Chi è Ambassador, o aspetta risposta, non vede la scheda dei percorsi in regalo.
  const asAmbassador = ambassador?.status === "pending" || ambassador?.status === "approved";
  // Come stanno andando i propri percorsi nel turno in corso, prima del verdetto.
  const inCourse = [latest.round, view.board.round].find((round) => round?.live && round.turn === turn?.number) ?? null;
  const chosen = path ? pending[path.id] ?? path.pick?.id ?? null : null;
  const picking = Boolean(path && path.alive && !path.excluded && !path.unclaimed && turn && !turn.closed && !tournament.finished);
  /** Come sta un percorso adesso, compreso l'andamento in diretta. */
  const standingOf = (item: PathView) => {
    const inGame = item.alive && !item.excluded && !item.unclaimed;
    const entry = inCourse?.entries.find((one) => one.id === item.id) ?? null;
    const going = !inGame || !entry ? null
      : entry.state === "out" ? "eliminato"
      : entry.state === "passed" ? "passa il turno"
      : entry.standing === "ahead" ? "sta vincendo"
      : entry.standing ? "per ora sarebbe fuori" : null;
    // «behind»: non è ancora fuori, ma per come sta andando lo sarebbe. Non va scritto in verde.
    const behind = going === "per ora sarebbe fuori";
    // Il teschio grande arriva a turno calcolato: prima, chi sta cadendo ha un teschietto sopra la sua squadra.
    const falling = behind || going === "eliminato";
    return { inGame, alive: inGame && entry?.state !== "out", behind, falling, text: going ?? pathState(item) };
  };
  /** Tocco su una vita persa: se si può rientrare si apre subito il pagamento. */
  function tapPath(item: PathView) {
    setSelected(item.id);
    const now = standingOf(item);
    if (now.alive || item.excluded || item.unclaimed || tournament.finished) return;
    if (item.rebuyOpen) setRebuyFor(item.id);
    else if (item.alive && turn && turn.number <= LAST_REBUY_TURN) pushToast("ok", "Potrai rientrare appena il turno viene calcolato.");
  }
  const rebuying = view.paths.find((item) => item.id === rebuyFor && item.rebuyOpen && !item.excluded) ?? null;
  const open = (next: Tab) => {
    setTab(next);
    window.scrollTo(0, 0);
    // Ogni scheda ha il suo indirizzo: «Indietro» torna alla scheda di prima e il link si può condividere.
    const url = new URL(window.location.href);
    if (next === "home") url.searchParams.delete("scheda");
    else url.searchParams.set("scheda", next);
    window.history.pushState(null, "", url);
  };
  useEffect(() => {
    const read = () => {
      const wanted = new URLSearchParams(window.location.search).get("scheda");
      setTab(TABS.find((item) => item.id === wanted)?.id ?? "home");
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  return (
    <div className="stack sv">
      <nav className="tabbar sv-tabbar" aria-label={`Sezioni di ${game.name}`}>
        {TABS.map((item) => (
          <button key={item.id} type="button" data-active={tab === item.id} aria-current={tab === item.id ? "page" : undefined} onClick={() => open(item.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {item.id === "campionato" ? game.league : item.label}
          </button>
        ))}
      </nav>

      {tab === "turni" ? <SurvivorTurns key={tournament.id} tournamentId={tournament.id} latest={latest} onBack={() => open("home")} /> : null}
      {tab === "giocatori" ? <SurvivorPlayers key={tournament.id} tournamentId={tournament.id} board={latest} /> : null}
      {tab === "statistiche" ? <SurvivorStats board={latest} paths={view.paths} turn={turn && !tournament.finished ? turn.number : null} /> : null}
      {tab === "campionato" ? <SurvivorSerieA key={tournament.id} calendar={view.calendar} current={turn?.number ?? null} latest={latest} /> : null}

      {tab !== "home" ? null : <>
      {screen.tournaments.length > 1 ? (
        <nav className="sv-chips" aria-label="Tornei">
          {screen.tournaments.map((item) => (
            <a key={item.id} className="chip" data-active={item.id === tournament.id} href={`${game.path}?torneo=${item.id}`}>
              {item.name}{item.isTest ? " (prova)" : ""}
            </a>
          ))}
        </nav>
      ) : null}

      <section className="card sv-head">
        <CompetitionLogo competition={competition} className="sv-mark" />
        <div>
          <h1>{tournament.name}</h1>
          <p>
            {tournament.isTest ? "Torneo di prova · " : ""}
            {tournament.finished ? "Concluso" : turn ? `Turno ${turn.number}${turn.matchday ? ` · Giornata ${turn.matchday}` : ""}` : "In preparazione"}
          </p>
        </div>
        {tournament.prizeText ? (
          /* Un importo breve si scrive in grande; un elenco di premi, un po' più piccolo. */
          <div className="sv-prize" data-long={tournament.prizeText.length > 16}>
            <small>Montepremi</small>
            <strong>{tournament.prizeText}</strong>
          </div>
        ) : null}
      </section>

      {/* Il conto alla rovescia serve a chi gioca o può ancora entrare, non a chi guarda soltanto. */}
      {turn && (view.entered || view.canEnter) ? <Countdown deadline={turn.deadlineAt} serverNow={view.now} closed={turn.closed} finished={tournament.finished} /> : null}

      <SurvivorTotals board={latest} />

      {path ? (
        <div className="sv-mine">
          <div className="sv-lives-head">
            <h2>{view.paths.length > 1 ? "Le tue vite" : "La tua vita"}</h2>
            {view.paths.length > 1 ? <span>{view.paths.filter((item) => standingOf(item).alive).length} su {view.paths.length} in gioco</span> : null}
          </div>
          <div className="sv-tabs" data-count={view.paths.length + (view.canAddPath ? 1 : 0)}>
            <div className="sv-tablist" role="tablist" aria-label="I tuoi percorsi">
            {view.paths.map((item, index) => {
              const now = standingOf(item);
              const waiting = item.unclaimed && !item.missed && !item.excluded;
              const dead = !now.inGame && !waiting;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={item.id === path.id}
                  aria-label={`${item.label}: ${now.text}${item.pick ? `, ${item.pick.name}` : ""}`}
                  data-out={dead}
                  data-wait={waiting}
                  data-rebuy={dead && item.rebuyOpen}
                  onClick={() => tapPath(item)}
                >
                  {dead ? <Skull className="sv-grave" /> : (
                    <>
                      {now.falling ? <Skull className="sv-falling" /> : (
                        <svg className="sv-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8-5.4-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.6-8 11-8 11z" /></svg>
                      )}
                      {!now.inGame || !turn || tournament.finished ? (
                        <em>{waiting ? "paga" : "ok"}</em>
                      ) : item.pick ? (
                        <SurvivorBadge teamName={item.pick.name} size={34} />
                      ) : (
                        <em>{turn.closed ? "–" : "?"}</em>
                      )}
                    </>
                  )}
                  <small>{dead && item.rebuyOpen ? "rientra" : index + 1}</small>
                </button>
              );
            })}
            </div>
            {busy === "addPath" ? (
              <button type="button" className="sv-adding" disabled aria-label="Aggiungo il percorso">
                <svg className="sv-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8-5.4-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.6-8 11-8 11z" /></svg>
                <em>…</em>
                <small>{view.paths.length + 1}</small>
              </button>
            ) : view.canAddPath ? (
              <button type="button" className="sv-add" disabled={busy !== null} aria-label="Aggiungi un altro percorso" onClick={() => void addPath()}>
                <b aria-hidden="true">+</b>
                <small>aggiungi</small>
              </button>
            ) : null}
          </div>
          {(() => {
            const now = standingOf(path);
            return (
              <div className="sv-chosen" data-out={!now.inGame || now.falling}>
                <p>
                  <strong>{path.label}</strong>
                  <span>{now.text}</span>
                </p>
                {!now.inGame || !turn || tournament.finished ? null : path.pick ? (
                  <b>{now.falling ? <Skull className="sv-skull" /> : null}<SurvivorBadge teamName={path.pick.name} size={24} />{path.pick.name}</b>
                ) : (
                  <em>{turn.closed ? "scelta d'ufficio" : "da scegliere"}</em>
                )}
                {path.pickHeld ? (
                  <small className="sv-held" role="alert">Partita rinviata: scegli un&apos;altra squadra. Se non cambi, alla chiusura ne ricevi una d&apos;ufficio.</small>
                ) : null}
                {path.unclaimed || path.excluded ? null : (
                  <small>
                    {path.thanksTo ? `Attivo grazie a ${path.thanksTo}` : path.referral ? "Percorso in regalo" : path.paid ? "Pagamento confermato" : "Pagamento da confermare"}
                  </small>
                )}
              </div>
            );
          })()}
        </div>
      ) : null}
      {view.entered && path && path.unclaimed && !path.missed && !path.excluded && !tournament.finished ? (
        screen.pay
          ? <PayCard pay={screen.pay} title={`Per giocare: ${path.label}`} reason={[view.myName, path.label].filter(Boolean).join(" · ")} paying={busy === "paid"} onPaid={() => void send({ action: "paid", pathId: path.id }, "paid")} />
          : <section className="card stack"><h2>{path.label}</h2><p>Per giocare conferma il pagamento con l&apos;organizzatore.</p></section>
      ) : null}
      {tournament.finished ? (
        <section className="card stack sv-winner">
          <h2>{tournament.split ? "Montepremi diviso" : "Abbiamo un vincitore"}</h2>
          {tournament.winners.map((winner, index) => <strong key={index}>{winner.name} · {winner.label}</strong>)}
        </section>
      ) : null}

      {guessCard}

      {!view.entered && !tournament.finished ? (
        <section className="card stack">
          <h2>{view.canEnter ? "Sei dei nostri?" : "Iscrizioni chiuse"}</h2>
          <p>
            {view.canEnter
              ? `A ogni turno scegli una squadra di ${game.league} che non hai già usato. Vince: vai avanti. Pareggia o perde: sei fuori. Per partecipare premi «Ho pagato» prima dell'inizio.`
              : "Il torneo è già iniziato: puoi seguire chi è ancora in gioco. Quando apre il prossimo lo annunciamo nel gruppo Telegram."}
          </p>
          {view.canEnter ? (
            <>
              <label>
                Codice invito (se ce l&apos;hai)
                <input type="text" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="MARIOROSSI-1" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={40} />
              </label>
              {invited && code === invited ? <p className="muted small">È il codice di chi ti ha invitato.</p> : null}
              {venue && code === venue.code ? <p className="muted small">È il codice di {venue.name}, preso dal QR.</p> : null}
              <button type="button" className="primary sv-big" disabled={busy !== null} onClick={() => void send({ action: "enter", code }, "enter")}>
                <BusyLabel pending={busy === "enter"} idle="Entra nella competizione" busy="Entro…" />
              </button>
            </>
          ) : null}
        </section>
      ) : null}

      {view.entered && path && (picking || !path.alive || path.excluded || path.history.length > 0) ? (
            <section className="card stack">
              <h2>{picking ? "Scegli la squadra" : view.paths.length > 1 ? `Squadre usate · ${path.label}` : "Squadre usate"}</h2>
              {path.alive && !path.excluded ? null : (
                <p className="sv-dead">
                  {path.excluded ? "Escluso dal torneo." : `Eliminato al turno ${path.eliminatedTurn}.`}
                  {path.rebuyOpen ? " Puoi ancora rientrare." : ""}
                </p>
              )}
              {path.rebuyOpen && !path.excluded ? (
                <button type="button" className="primary sv-big" onClick={() => setRebuyFor(path.id)}>Rientra in gioco</button>
              ) : null}

              {picking && turn ? (
                <>
                  <p>
                    {view.paths.length > 1 ? `${path.label}. ` : ""}
                    {turn.deadlineAt ? `Si chiude ${WHEN.format(turn.deadlineAt)}.` : "Si chiude quando lo decide l'organizzatore."}
                  </p>
                  {path.choices.length > 0 && turn ? (
                    <div className="cs sv-pick">
                      <MatchDays badge={SurvivorBadge}
                        matches={turn.matches}
                        team={(match, side, content) => {
                          const choice = path.choices.find((item) => item.id === (side === "home" ? match.homeId : match.awayId));
                          if (!choice) return <div className="cs-team">{content}</div>;
                          return (
                            <button
                              type="button"
                              className="cs-team sv-club"
                              data-side={side}
                              aria-pressed={choice.id === chosen}
                              disabled={choice.blocked !== null || busy !== null}
                              data-blocked={choice.blocked !== null}
                              data-used={choice.blocked?.includes("già usato") ?? false}
                              title={choice.blocked ?? undefined}
                              onClick={() => {
                                if (choice.id !== chosen) setAsking({ pathId: path.id, clubId: choice.id, name: choice.name, previous: path.pick?.name ?? null });
                              }}
                            >
                              {content}
                            </button>
                          );
                        }}
                      />
                    </div>
                  ) : null}
                </>
              ) : null}

              {path.history.length > 0 ? (
                <ul className="sv-history" aria-label="Squadre già usate">
                  {path.history.map((item) => (
                    <li key={item.turn} data-outcome={item.outcome}>
                      <small>Turno {item.turn}</small> {item.club.name} <small>{OUTCOME[item.outcome]}</small>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
      ) : null}

      {rebuying ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setRebuyFor(null)}>
          <div className="modal stack sv-rebuy" role="dialog" aria-modal="true" aria-label={`Rientro · ${rebuying.label}`} onClick={(event) => event.stopPropagation()}>
            <p className="sv-dead"><Skull className="sv-skull" />{rebuying.label}: eliminato al turno {rebuying.eliminatedTurn}.</p>
            {screen.pay
              ? <PayCard rebuy pay={screen.pay} title={`Rientro · ${rebuying.label}`} reason={[view.myName, "rientro", rebuying.label].filter(Boolean).join(" · ")} paying={busy === "rebuy"} onPaid={() => void send({ action: "rebuy", pathId: rebuying.id }, "rebuy")} />
              : <p className="muted">Il pagamento non è ancora attivo: chiedi all&apos;organizzatore come rientrare.</p>}
            <button type="button" className="ghost sv-big" onClick={() => setRebuyFor(null)}>Annulla</button>
          </div>
        </div>
      ) : null}

      {asking && turn ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setAsking(null)}>
          <div className="modal stack sv-confirm" role="dialog" aria-modal="true" aria-labelledby="sv-confirm-title" onClick={(event) => event.stopPropagation()}>
            <SurvivorBadge teamName={asking.name} size={56} />
            <h2 id="sv-confirm-title">Confermi di scegliere {asking.name}?</h2>
            <p>
              {turn.deadlineAt
                ? `Puoi cambiare fino ${untilText(turn.deadlineAt, Date.now())}.`
                : "Puoi cambiare finché l'organizzatore non chiude le scelte."}
              {asking.previous ? ` Prende il posto di ${asking.previous}.` : ""}
            </p>
            <button type="button" className="primary sv-big" onClick={() => void choose(asking.pathId, asking.clubId, asking.name)}>Sì, confermo</button>
            <button type="button" className="ghost sv-big" onClick={() => setAsking(null)}>Annulla</button>
          </div>
        </div>
      ) : null}

      {offering && guess ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setOffering(false)}>
          <div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="sv-offer-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="sv-offer-title">Non hai ancora scelto il gioco bonus</h2>
            <p>Vuoi fare il tuo pronostico?</p>
            <PronosticoCard item={guess} onChange={(next) => { setGuess(next); setOffering(false); }} />
            <button type="button" className="ghost sv-big" onClick={() => setOffering(false)}>Non ora</button>
          </div>
        </div>
      ) : null}

      {asAmbassador ? <AmbassadorPanel ambassador={ambassador} onShare={view.inviteCode ? () => void share() : null} /> : null}

      {!asAmbassador && view.entered && (view.inviteCode || view.invites.confirmed + view.invites.waiting > 0) ? (
        <section className="card stack">
          <h2>Invita i tuoi amici</h2>
          {view.invites.confirmed + view.invites.waiting > 0 ? (
            <p>
              <strong>{view.invites.confirmed === 1 ? "Hai portato 1 persona" : `Hai portato ${view.invites.confirmed} persone`}</strong>
              {view.invites.waiting > 0 ? ` · ${view.invites.waiting} in attesa di conferma del pagamento` : ""}
            </p>
          ) : null}
          {view.inviteCode ? (
            <>
              <p>
                {view.giftsDone
                  ? "Hai già i tuoi due percorsi in regalo."
                  : "Invita un amico col tasto qui sotto: il link porta già il tuo codice. Se entra e preme «Ho pagato» prima dell'inizio, ricevi un percorso gratis (max 2)."}
              </p>
              <p className="sv-code">{view.inviteCode}</p>
              <button type="button" className="primary" onClick={() => void share()}>Invita un amico</button>
            </>
          ) : null}
        </section>
      ) : null}

      {ambassador?.canApply ? (
        <AmbassadorOffer
          key={tournament.id}
          ambassador={ambassador}
          busy={busy === "ambassador"}
          onSend={async (request) => {
            const data = await send({ action: "ambassador", ...request }, "ambassador");
            if (data) pushToast("ok", "Richiesta inviata");
            return data !== null;
          }}
        />
      ) : null}

      {latest.round ? <TurnPicks round={latest.round} onOpen={() => open("turni")} /> : null}

      <GameInfoLink competition={competition} />
      </>}
    </div>
  );
}
