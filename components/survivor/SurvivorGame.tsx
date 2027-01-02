"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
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
import { deadlineText } from "@/lib/i18n/dates";
import type { Translate } from "@/lib/i18n/language";
import { messageIn } from "@/lib/i18n/messages";
import { requestErrorText } from "@/lib/request-error";
import { pushToast } from "@/lib/toast";
import type { PayInfo } from "@/lib/games";
import type { PronosticoScreen } from "@/lib/server/pronostico";
import type { Board } from "@/lib/survivor/board";
import { shouldOffer } from "@/lib/pronostico";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { friendHref } from "@/lib/survivor/invite";
import { pathName } from "@/lib/survivor/labels";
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

const outcomeText = (outcome: PathView["history"][number]["outcome"], t: Translate) => ({
  pending: t("in attesa", "waiting"),
  won: t("vinta", "won"),
  lost: t("persa", "lost"),
  postponed: t("rinviata", "postponed"),
})[outcome];

function pathState(path: PathView, t: Translate) {
  if (path.excluded) return t("escluso", "removed");
  if (path.missed) return t("fuori: non confermato in tempo", "out: not confirmed in time");
  if (path.unclaimed) return t("da pagare", "to be paid");
  return path.alive ? t("in gioco", "still in") : t(`fuori al turno ${path.eliminatedTurn}`, `out in round ${path.eliminatedTurn}`);
}

const REFRESH_MS = 60_000;

const TABS = [
  { id: "home", label: ["Home", "Home"], icon: "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" },
  { id: "turni", label: ["Giornate", "Rounds"], icon: "M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01" },
  { id: "giocatori", label: ["Giocatori", "Players"], icon: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.5a3 3 0 0 1 0 5.5M18 14.5c1.8.8 3 2.8 3 5.5" },
  { id: "statistiche", label: ["Strategia", "Strategy"], icon: "M5 20v-7M12 20V4M19 20v-11M3 20h18" },
  { id: "campionato", label: ["Campionato", "League"], icon: "M4 6.5h16V20H4zM8 4v4M16 4v4M4 11h16" },
] as const;

type Tab = (typeof TABS)[number]["id"];

export function SurvivorGame({ initial, pronostico, venue = null, invited = null }: { initial: Screen; pronostico: PronosticoScreen | null; venue?: { name: string; code: string } | null; invited?: string | null }) {
  const { language, t } = useLanguage();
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
        <p>{t("Nessun torneo aperto in questo momento. Torna presto.", "There is no open tournament right now. Come back soon.")}</p>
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
      if (!response.ok) throw new Error(data.error || t("Operazione non riuscita.", "That didn't work. Please try again."));
      // Conta solo la risposta all'ultimo tocco.
      if (ticket === turnOfRequest.current) {
        setScreen(data);
        setPending({});
        setFresh(null);
      }
      return data;
    } catch (error) {
      setPending({});
      pushToast("err", requestErrorText(error, language));
      return null;
    } finally {
      if (ticket === turnOfRequest.current) setBusy(null);
    }
  }

  async function choose(pathId: string, clubId: string, name: string) {
    setAsking(null);
    setPending((current) => ({ ...current, [pathId]: clubId }));
    if (!await send({ action: "pick", pathId, clubId }, "pick")) return;
    pushToast("ok", `${t("Scelta salvata", "Pick saved")}: ${name}`);
    if (shouldOffer(guess, Date.now())) setOffering(true);
  }

  /** Il percorso nuovo si apre subito, accanto agli altri. */
  async function addPath() {
    const before = new Set(view!.paths.map((item) => item.id));
    const data = await send({ action: "addPath" }, "addPath");
    const added = data?.view?.paths.find((item) => !before.has(item.id));
    if (!added) return;
    setSelected(added.id);
    pushToast("ok", `${pathName(added.label, t)} ${t("aggiunto", "added")}`);
  }

  async function share() {
    // Il link porta già il codice; scritto nel messaggio resta per chi apre il sito da un'altra parte.
    const url = `${window.location.origin}${friendHref(competition, view!.inviteCode!)}`;
    const text = t(
      `Entra in ${game.name} con me. Apri il link: il mio codice ${view!.inviteCode} è già dentro.`,
      `Play ${game.name} with me. Open the link: my code ${view!.inviteCode} is already in it.`,
    );
    try {
      if (navigator.share) await navigator.share({ title: game.name, text, url });
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        pushToast("ok", t("Invito copiato", "Invitation copied"));
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") window.prompt(t("Copia l'invito", "Copy the invitation"), `${text} ${url}`);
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
    // Non è ancora fuori, ma per come sta andando lo sarebbe: non va scritto in verde.
    const behind = inGame && entry !== null && entry.state !== "out" && entry.state !== "passed" && entry.standing !== null && entry.standing !== "ahead";
    const going = !inGame || !entry ? null
      : entry.state === "out" ? t("eliminato", "out")
      : entry.state === "passed" ? t("passa il turno", "through to the next round")
      : entry.standing === "ahead" ? t("sta vincendo", "winning")
      : behind ? t("per ora sarebbe fuori", "would be out as it stands") : null;
    // Il teschio grande arriva a turno calcolato: prima, chi sta cadendo ha un teschietto sopra la sua squadra.
    const falling = behind || (inGame && entry?.state === "out");
    return { inGame, alive: inGame && entry?.state !== "out", behind, falling, text: going ?? pathState(item, t) };
  };
  /** Tocco su una vita persa: se si può rientrare si apre subito il pagamento. */
  function tapPath(item: PathView) {
    setSelected(item.id);
    const now = standingOf(item);
    if (now.alive || item.excluded || item.unclaimed || tournament.finished) return;
    if (item.rebuyOpen) setRebuyFor(item.id);
    else if (item.alive && turn && turn.number <= LAST_REBUY_TURN) pushToast("ok", t("Potrai rientrare appena il turno viene calcolato.", "You can get back in as soon as the round has been settled."));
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
      <nav className="tabbar sv-tabbar" aria-label={t(`Sezioni di ${game.name}`, `${game.name} sections`)}>
        {TABS.map((item) => (
          <button key={item.id} type="button" data-active={tab === item.id} aria-current={tab === item.id ? "page" : undefined} onClick={() => open(item.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {item.id === "campionato" ? game.league : t(item.label[0], item.label[1])}
          </button>
        ))}
      </nav>

      {tab === "turni" ? <SurvivorTurns key={tournament.id} tournamentId={tournament.id} latest={latest} onBack={() => open("home")} /> : null}
      {tab === "giocatori" ? <SurvivorPlayers key={tournament.id} tournamentId={tournament.id} board={latest} /> : null}
      {tab === "statistiche" ? <SurvivorStats board={latest} paths={view.paths} turn={turn && !tournament.finished ? turn.number : null} /> : null}
      {tab === "campionato" ? <SurvivorSerieA key={tournament.id} calendar={view.calendar} current={turn?.number ?? null} latest={latest} /> : null}

      {tab !== "home" ? null : <>
      {screen.tournaments.length > 1 ? (
        <nav className="sv-chips" aria-label={t("Tornei", "Tournaments")}>
          {screen.tournaments.map((item) => (
            <a key={item.id} className="chip" data-active={item.id === tournament.id} href={`${game.path}?torneo=${item.id}`}>
              {item.name}{item.isTest ? t(" (prova)", " (test)") : ""}
            </a>
          ))}
        </nav>
      ) : null}

      <section className="card sv-head">
        <CompetitionLogo competition={competition} className="sv-mark" />
        <div>
          <h1>{tournament.name}</h1>
          <p>
            {tournament.isTest ? t("Torneo di prova · ", "Test tournament · ") : ""}
            {tournament.finished ? t("Concluso", "Finished") : turn ? `${t("Turno", "Round")} ${turn.number}${turn.matchday ? ` · ${t("Giornata", "Matchday")} ${turn.matchday}` : ""}` : t("In preparazione", "Being set up")}
          </p>
        </div>
        {tournament.prizeText ? (
          /* Un importo breve si scrive in grande; un elenco di premi, un po' più piccolo. */
          <div className="sv-prize" data-long={tournament.prizeText.length > 16}>
            <small>{t("Montepremi", "Prize pool")}</small>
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
            <h2>{view.paths.length > 1 ? t("Le tue vite", "Your lives") : t("La tua vita", "Your life")}</h2>
            {view.paths.length > 1 ? <span>{view.paths.filter((item) => standingOf(item).alive).length} {t("su", "of")} {view.paths.length} {t("in gioco", "still in")}</span> : null}
          </div>
          <div className="sv-tabs" data-count={view.paths.length + (view.canAddPath ? 1 : 0)}>
            <div className="sv-tablist" role="tablist" aria-label={t("I tuoi percorsi", "Your entries")}>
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
                  aria-label={`${pathName(item.label, t)}: ${now.text}${item.pick ? `, ${item.pick.name}` : ""}`}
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
                        <em>{waiting ? t("paga", "pay") : "ok"}</em>
                      ) : item.pick ? (
                        <SurvivorBadge teamName={item.pick.name} size={34} />
                      ) : (
                        <em>{turn.closed ? "–" : "?"}</em>
                      )}
                    </>
                  )}
                  <small>{dead && item.rebuyOpen ? t("rientra", "re-enter") : index + 1}</small>
                </button>
              );
            })}
            </div>
            {busy === "addPath" ? (
              <button type="button" className="sv-adding" disabled aria-label={t("Aggiungo il percorso", "Adding the entry")}>
                <svg className="sv-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8-5.4-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.6-8 11-8 11z" /></svg>
                <em>…</em>
                <small>{view.paths.length + 1}</small>
              </button>
            ) : view.canAddPath ? (
              <button type="button" className="sv-add" disabled={busy !== null} aria-label={t("Aggiungi un altro percorso", "Add another entry")} onClick={() => void addPath()}>
                <b aria-hidden="true">+</b>
                <small>{t("aggiungi", "add")}</small>
              </button>
            ) : null}
          </div>
          {(() => {
            const now = standingOf(path);
            return (
              <div className="sv-chosen" data-out={!now.inGame || now.falling}>
                <p>
                  <strong>{pathName(path.label, t)}</strong>
                  <span>{now.text}</span>
                </p>
                {!now.inGame || !turn || tournament.finished ? null : path.pick ? (
                  <b>{now.falling ? <Skull className="sv-skull" /> : null}<SurvivorBadge teamName={path.pick.name} size={24} />{path.pick.name}</b>
                ) : (
                  <em>{turn.closed ? t("scelta d'ufficio", "automatic pick") : t("da scegliere", "to pick")}</em>
                )}
                {path.pickHeld ? (
                  <small className="sv-held" role="alert">{t("Partita rinviata: scegli un'altra squadra. Se non cambi, alla chiusura ne ricevi una d'ufficio.", "Match postponed: pick another team. If you don't, you get one automatically when picks close.")}</small>
                ) : null}
                {path.unclaimed || path.excluded ? null : (
                  <small>
                    {path.thanksTo ? t(`Attivo grazie a ${path.thanksTo}`, `Active thanks to ${path.thanksTo}`) : path.referral ? t("Percorso in regalo", "Free entry") : path.paid ? t("Pagamento confermato", "Payment confirmed") : t("Pagamento da confermare", "Payment to be confirmed")}
                  </small>
                )}
              </div>
            );
          })()}
        </div>
      ) : null}
      {view.entered && path && path.unclaimed && !path.missed && !path.excluded && !tournament.finished ? (
        screen.pay
          ? <PayCard pay={screen.pay} title={`${t("Per giocare", "To play")}: ${pathName(path.label, t)}`} reason={[view.myName, path.label].filter(Boolean).join(" · ")} paying={busy === "paid"} onPaid={() => void send({ action: "paid", pathId: path.id }, "paid")} />
          : <section className="card stack"><h2>{pathName(path.label, t)}</h2><p>{t("Per giocare conferma il pagamento con l'organizzatore.", "To play, confirm your payment with the organiser.")}</p></section>
      ) : null}
      {tournament.finished ? (
        <section className="card stack sv-winner">
          <h2>{tournament.split ? t("Montepremi diviso", "Prize pool shared") : t("Abbiamo un vincitore", "We have a winner")}</h2>
          {tournament.winners.map((winner, index) => <strong key={index}>{winner.name} · {pathName(winner.label, t)}</strong>)}
        </section>
      ) : null}

      {guessCard}

      {!view.entered && !tournament.finished ? (
        <section className="card stack">
          <h2>{view.canEnter ? t("Sei dei nostri?", "Are you in?") : t("Iscrizioni chiuse", "Entries closed")}</h2>
          <p>
            {view.canEnter
              ? t(
                `A ogni turno scegli una squadra di ${game.league} che non hai già usato. Vince: vai avanti. Pareggia o perde: sei fuori. Per partecipare premi «Ho pagato» prima dell'inizio.`,
                `Every round, pick a ${game.league} team you haven't used yet. It wins: you go through. It draws or loses: you're out. To take part, tap “I've paid” before the start.`,
              )
              : t("Il torneo è già iniziato: puoi seguire chi è ancora in gioco. Quando apre il prossimo lo annunciamo nel gruppo Telegram.", "The tournament has already started: you can follow who is still in. We'll announce the next one in the Telegram group.")}
          </p>
          {view.canEnter ? (
            <>
              <label>
                {t("Codice invito (se ce l'hai)", "Invitation code (if you have one)")}
                <input type="text" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="MARIOROSSI-1" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={40} />
              </label>
              {invited && code === invited ? <p className="muted small">{t("È il codice di chi ti ha invitato.", "This is the code of the person who invited you.")}</p> : null}
              {venue && code === venue.code ? <p className="muted small">{t(`È il codice di ${venue.name}, preso dal QR.`, `This is the code for ${venue.name}, from the QR code.`)}</p> : null}
              <button type="button" className="primary sv-big" disabled={busy !== null} onClick={() => void send({ action: "enter", code }, "enter")}>
                <BusyLabel pending={busy === "enter"} idle={t("Entra nella competizione", "Join the competition")} busy={t("Entro…", "Joining…")} />
              </button>
            </>
          ) : null}
        </section>
      ) : null}

      {view.entered && path && (picking || !path.alive || path.excluded || path.history.length > 0) ? (
            <section className="card stack">
              <h2>{picking ? t("Scegli la squadra", "Pick your team") : view.paths.length > 1 ? `${t("Squadre usate", "Teams used")} · ${pathName(path.label, t)}` : t("Squadre usate", "Teams used")}</h2>
              {path.alive && !path.excluded ? null : (
                <p className="sv-dead">
                  {path.excluded ? t("Escluso dal torneo.", "Removed from the tournament.") : t(`Eliminato al turno ${path.eliminatedTurn}.`, `Out in round ${path.eliminatedTurn}.`)}
                  {path.rebuyOpen ? t(" Puoi ancora rientrare.", " You can still get back in.") : ""}
                </p>
              )}
              {path.rebuyOpen && !path.excluded ? (
                <button type="button" className="primary sv-big" onClick={() => setRebuyFor(path.id)}>{t("Rientra in gioco", "Get back in")}</button>
              ) : null}

              {picking && turn ? (
                <>
                  <p>
                    {view.paths.length > 1 ? `${pathName(path.label, t)}. ` : ""}
                    {turn.deadlineAt ? `${t("Si chiude", "Picks close")} ${deadlineText(language, turn.deadlineAt)}.` : t("Si chiude quando lo decide l'organizzatore.", "Picks close when the organiser decides.")}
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
                              title={choice.blocked ? messageIn(language, choice.blocked) : undefined}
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
                <ul className="sv-history" aria-label={t("Squadre già usate", "Teams already used")}>
                  {path.history.map((item) => (
                    <li key={item.turn} data-outcome={item.outcome}>
                      <small>{t("Turno", "Round")} {item.turn}</small> {item.club.name} <small>{outcomeText(item.outcome, t)}</small>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
      ) : null}

      {rebuying ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setRebuyFor(null)}>
          <div className="modal stack sv-rebuy" role="dialog" aria-modal="true" aria-label={`${t("Rientro", "Re-entry")} · ${pathName(rebuying.label, t)}`} onClick={(event) => event.stopPropagation()}>
            <p className="sv-dead"><Skull className="sv-skull" />{pathName(rebuying.label, t)}: {t("eliminato al turno", "out in round")} {rebuying.eliminatedTurn}.</p>
            {screen.pay
              ? <PayCard rebuy pay={screen.pay} title={`${t("Rientro", "Re-entry")} · ${pathName(rebuying.label, t)}`} reason={[view.myName, "rientro", rebuying.label].filter(Boolean).join(" · ")} paying={busy === "rebuy"} onPaid={() => void send({ action: "rebuy", pathId: rebuying.id }, "rebuy")} />
              : <p className="muted">{t("Il pagamento non è ancora attivo: chiedi all'organizzatore come rientrare.", "Payment isn't available yet: ask the organiser how to get back in.")}</p>}
            <button type="button" className="ghost sv-big" onClick={() => setRebuyFor(null)}>{t("Annulla", "Cancel")}</button>
          </div>
        </div>
      ) : null}

      {asking && turn ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setAsking(null)}>
          <div className="modal stack sv-confirm" role="dialog" aria-modal="true" aria-labelledby="sv-confirm-title" onClick={(event) => event.stopPropagation()}>
            <SurvivorBadge teamName={asking.name} size={56} />
            <h2 id="sv-confirm-title">{t(`Confermi di scegliere ${asking.name}?`, `Confirm ${asking.name} as your pick?`)}</h2>
            <p>
              {turn.deadlineAt
                ? `${t("Puoi cambiare fino", "You can change it until")} ${untilText(turn.deadlineAt, Date.now(), language)}.`
                : t("Puoi cambiare finché l'organizzatore non chiude le scelte.", "You can change it until the organiser closes the picks.")}
              {asking.previous ? t(` Prende il posto di ${asking.previous}.`, ` It replaces ${asking.previous}.`) : ""}
            </p>
            <button type="button" className="primary sv-big" onClick={() => void choose(asking.pathId, asking.clubId, asking.name)}>{t("Sì, confermo", "Yes, confirm")}</button>
            <button type="button" className="ghost sv-big" onClick={() => setAsking(null)}>{t("Annulla", "Cancel")}</button>
          </div>
        </div>
      ) : null}

      {offering && guess ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setOffering(false)}>
          <div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="sv-offer-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="sv-offer-title">{t("Non hai ancora scelto il gioco bonus", "You haven't played the bonus game yet")}</h2>
            <p>{t("Vuoi fare il tuo pronostico?", "Want to make your prediction?")}</p>
            <PronosticoCard item={guess} onChange={(next) => { setGuess(next); setOffering(false); }} />
            <button type="button" className="ghost sv-big" onClick={() => setOffering(false)}>{t("Non ora", "Not now")}</button>
          </div>
        </div>
      ) : null}

      {asAmbassador ? <AmbassadorPanel ambassador={ambassador} onShare={view.inviteCode ? () => void share() : null} /> : null}

      {!asAmbassador && view.entered && (view.inviteCode || view.invites.confirmed + view.invites.waiting > 0) ? (
        <section className="card stack">
          <h2>{t("Invita i tuoi amici", "Invite your friends")}</h2>
          {view.invites.confirmed + view.invites.waiting > 0 ? (
            <p>
              <strong>{view.invites.confirmed === 1 ? t("Hai portato 1 persona", "You brought 1 person") : t(`Hai portato ${view.invites.confirmed} persone`, `You brought ${view.invites.confirmed} people`)}</strong>
              {view.invites.waiting > 0 ? ` · ${view.invites.waiting} ${t("in attesa di conferma del pagamento", "waiting for payment confirmation")}` : ""}
            </p>
          ) : null}
          {view.inviteCode ? (
            <>
              <p>
                {view.giftsDone
                  ? t("Hai già i tuoi due percorsi in regalo.", "You already have your two free entries.")
                  : t("Invita un amico col tasto qui sotto: il link porta già il tuo codice. Se entra e preme «Ho pagato» prima dell'inizio, ricevi un percorso gratis (max 2).", "Invite a friend with the button below: the link already carries your code. If they join and tap “I've paid” before the start, you get a free entry (max 2).")}
              </p>
              <p className="sv-code">{view.inviteCode}</p>
              <button type="button" className="primary" onClick={() => void share()}>{t("Invita un amico", "Invite a friend")}</button>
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
            if (data) pushToast("ok", t("Richiesta inviata", "Request sent"));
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
