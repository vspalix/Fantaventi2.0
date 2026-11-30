"use client";

import { useEffect, useRef, useState } from "react";
import { recall, remember } from "@/lib/client-memory";
import { readableError } from "@/lib/feedback";
import type { CupPlace, CupSide, CupView, CupViewMatch, CupViewRound } from "@/lib/server/cup-view";

/** Quante sfide alla volta nelle coppe grandi. */
const PAGE = 20;

function decimal(value: number) {
  return value.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function days(matchdays: readonly number[]) {
  const first = matchdays[0];
  const last = matchdays[matchdays.length - 1];
  return first === last ? `giornata ${first}` : `giornate ${first}–${last}`;
}

const isSide = (place: CupPlace): place is CupSide => place !== null && place !== "tbd";

/** I punti provvisori della giornata in corso, per squadra. */
type Live = { matchday: number; points: ReadonlyMap<string, number> } | null;

/** Il totale di un turno in corso: le giornate calcolate più quella che si sta giocando. */
function totalOf(side: CupSide, round: CupViewRound, live: Live) {
  const added = live && side.teamId && !round.settled && round.matchdays.includes(live.matchday)
    && side.legs[round.matchdays.indexOf(live.matchday)] === null
    ? live.points.get(side.teamId)
    : undefined;
  if (added === undefined) return { total: side.total, live: false };
  return { total: Math.round(((side.total ?? 0) + added) * 100) / 100, live: true };
}

function Line({ place, match, round, live, numbered }: { place: CupPlace; match: CupViewMatch; round: CupViewRound; live: Live; numbered: boolean }) {
  if (!isSide(place)) {
    return (
      <span className="cup-line" data-empty="true">
        {numbered ? <b /> : null}
        <span>{place === "tbd" ? "Da decidere" : "Passa il turno senza giocare"}</span>
        <em />
      </span>
    );
  }
  const score = totalOf(place, round, live);
  const result = match.winnerSeed === null ? undefined : match.winnerSeed === place.seed ? "win" : "out";
  return (
    <span className="cup-line" data-result={match.reason === "bye" ? undefined : result}>
      {/* Il numero è il posto in classifica: nel sorteggio non vuol dire niente. */}
      {numbered ? <b aria-label={`${place.seed}ª in classifica`}>{place.teamId ? place.seed : ""}</b> : null}
      <span>
        {place.name}
        {result === "win" && match.reason !== "bye" ? <i>passa</i> : null}
        {place.person ? <small>{place.person}</small> : null}
        {round.matchdays.length > 1 && place.legs.some((leg) => leg !== null) ? (
          <small>{place.legs.map((leg) => (leg === null ? "–" : decimal(leg))).join(" + ")}</small>
        ) : null}
      </span>
      <em data-live={score.live}>{score.total === null ? "" : decimal(score.total)}</em>
    </span>
  );
}

function Match({ match, round, mine, live, numbered }: { match: CupViewMatch; round: CupViewRound; mine: boolean; live: Live; numbered: boolean }) {
  return (
    <li data-mine={mine}>
      <Line place={match.home} match={match} round={round} live={live} numbered={numbered} />
      <Line place={match.away} match={match} round={round} live={live} numbered={numbered} />
      {match.reason === "ranking" ? <p>Pari punti: passa chi era meglio in classifica.</p> : null}
      {match.reason === "previous" ? <p>Pari punti: passa chi ne aveva fatti di più nei turni precedenti.</p> : null}
      {match.reason === "draw" ? <p>Pari punti: passa chi è uscito prima nel sorteggio.</p> : null}
      {match.reason === "forfeit" ? <p>Turno vinto perché l&apos;avversaria ha lasciato la lega.</p> : null}
    </li>
  );
}

function holds(match: CupViewMatch, teamId: string | null) {
  return Boolean(teamId) && [match.home, match.away].some((place) => isSide(place) && place.teamId === teamId);
}

/** Dove sta la propria squadra, in una riga. */
function myStory(view: CupView) {
  if (!view.myTeamId || view.status === "preview" || view.status === "off") return null;
  const path = view.rounds.flatMap((round) => round.matches.filter((match) => holds(match, view.myTeamId)).map((match) => ({ round, match })));
  const last = path.at(-1);
  if (!last) return view.status === "fixed" ? "La tua squadra non è tra le qualificate." : "Con la classifica di adesso la tua squadra resta fuori dalla coppa.";
  const me = [last.match.home, last.match.away].find((place) => isSide(place) && place.teamId === view.myTeamId) as CupSide;
  const other = [last.match.home, last.match.away].find((place) => place !== me) ?? null;
  const rival = isSide(other) ? other.name : null;
  if (view.champion?.teamId === view.myTeamId) return "Hai vinto la coppa.";
  if (last.match.winnerSeed !== null && last.match.winnerSeed !== me.seed) {
    return `La tua squadra è stata eliminata: ${last.round.name.toLowerCase()}${rival ? ` contro ${rival}` : ""}.`;
  }
  if (view.status === "provisional" && !view.direct) {
    return `Con la classifica di adesso la tua squadra è ${me.seed}ª: ${rival ? `affronterebbe ${rival}` : "salterebbe il primo turno"}.`;
  }
  return `${last.round.name}: ${rival ? `affronti ${rival}` : "aspetti l'avversaria"}.`;
}

/**
 * Il tabellone della coppa. Con `matchday` mostra solo il turno di quella giornata
 * (pagina «Risultati»), altrimenti tutti i turni.
 */
export function CupBracket({
  leagueId,
  matchday,
  live = null,
  onOpenAll,
}: {
  leagueId: string;
  matchday?: number;
  live?: Live;
  onOpenAll?: () => void;
}) {
  const address = `/api/leagues/${leagueId}/cup`;
  const [view, setView] = useState<CupView | null>(() => recall<CupView>(address));
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [attempt, setAttempt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);

  // Il turno scelto resta in vista nella fila dei turni, senza muovere la pagina.
  useEffect(() => {
    const row = strip.current;
    const chosen = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (row && chosen) row.scrollLeft = chosen.offsetLeft - row.offsetLeft - (row.clientWidth - chosen.clientWidth) / 2;
  }, [view, picked]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const kept = recall<CupView>(address);
    if (kept) setView(kept);
    void fetch(address)
      .then(async (response) => {
        const body = await response.json() as CupView & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Tabellone non disponibile.");
        remember(address, body);
        if (!cancelled) setView(body);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(readableError(reason, "Tabellone non disponibile."));
      });
    return () => {
      cancelled = true;
    };
  }, [address, attempt]);

  if (error) {
    return (
      <article className="card cup">
        <p className="banner">{error}</p>
        <button className="ghost" type="button" onClick={() => setAttempt((current) => current + 1)}>Riprova</button>
      </article>
    );
  }
  if (!view) return <div className="skeleton skeleton-card" role="status" aria-label="Carico il tabellone" />;
  if (view.status === "off") {
    return (
      <article className="card cup">
        <p className="small muted">
          {!view.to
            ? "Questa lega non ha una coppa."
            : view.direct
              ? "Per giocare servono almeno due squadre: condividi il codice invito prima che chiudano le formazioni della prima giornata. Se è già passata, l'admin può spostare la giornata di inizio."
              : "Per la coppa servono almeno due squadre."}
        </p>
      </article>
    );
  }
  const single = matchday !== undefined;
  const open = view.rounds.findIndex((round) => !round.settled);
  const index = single
    ? Math.max(0, view.rounds.findIndex((round) => round.matchdays.includes(matchday)))
    : picked ?? (open >= 0 ? open : view.rounds.length - 1);
  const round = view.rounds[index];
  if (!round) return null;
  const ordered = [...round.matches].sort((left, right) => Number(holds(right, view.myTeamId)) - Number(holds(left, view.myTeamId)));
  const inCourse = Boolean(live && !round.settled && round.matchdays.includes(live.matchday) && view.status === "fixed");
  const story = myStory(view);

  return (
    <>
      {view.champion && !single ? (
        <article className="card cup-champion">
          <p className="small muted">Vince la coppa</p>
          <strong>{view.champion.name}</strong>
          {view.champion.person ? <p className="small muted">{view.champion.person}</p> : null}
        </article>
      ) : null}
      <article className="card cup">
        <div className="gd-title">
          <h2>{single ? `Coppa · ${round.name}` : "Tabellone"}</h2>
          {inCourse ? <span className="h2h-live">in corso</span> : null}
        </div>
        <p className="small muted">
          {view.status === "preview"
            ? view.direct
              ? `${view.size} squadre iscritte finora. Gli accoppiamenti si sorteggiano alla chiusura delle formazioni della giornata ${view.from}.`
              : `Dalla giornata ${view.from}. I nomi compaiono dopo la prima giornata di regular season calcolata.`
            : view.status === "provisional"
              ? `Provvisorio: segue la classifica di adesso e si fissa all'inizio della coppa (giornata ${view.from}).`
              : `${view.size} squadre, giornate ${view.from}–${view.to}. Passa chi fa più fantapunti.`}
        </p>
        {story ? <p className="cup-story">{story}</p> : null}
        {!single && view.rounds.length > 1 ? (
          <div className="cup-rounds" role="tablist" aria-label="Turni della coppa" ref={strip}>
            {view.rounds.map((item, at) => (
              <button
                key={item.matchdays[0]}
                type="button"
                role="tab"
                aria-selected={at === index}
                onClick={() => { setPicked(at); setVisible(PAGE); }}
              >
                <strong>{item.name}</strong>
                <small>{days(item.matchdays)}</small>
              </button>
            ))}
          </div>
        ) : <p className="small muted">{days(round.matchdays).replace(/^g/, "G")}</p>}
        <ul className="cup-matches" data-numbered={!view.direct}>
          {ordered.slice(0, visible).map((match, at) => (
            <Match
              key={isSide(match.home) ? match.home.seed : `posto-${at}`}
              match={match}
              round={round}
              mine={holds(match, view.myTeamId)}
              live={live}
              numbered={!view.direct}
            />
          ))}
        </ul>
        {ordered.length > visible ? (
          <button className="ghost" type="button" onClick={() => setVisible(visible + PAGE)}>
            Mostra altre {Math.min(PAGE, ordered.length - visible)}
          </button>
        ) : null}
        {onOpenAll ? <button className="ghost" type="button" onClick={onOpenAll}>Tutto il tabellone</button> : null}
      </article>
    </>
  );
}
