"use client";

import { useEffect, useState } from "react";
import { recall, remember } from "@/lib/client-memory";
import { readableError } from "@/lib/feedback";
import { AVERAGE_RIVAL } from "@/lib/h2h";
import { fantapuntiToGoals, type GoalBand } from "@/lib/league-rules";
import type { H2hFixtures as Fixtures, H2hSide } from "@/lib/server/h2h-fixtures";

/** Quante sfide alla volta nelle leghe grandi. */
const PAGE = 20;

function decimal(value: number) {
  return value.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

/** Il numero grande della sfida: i gol, oppure i fantapunti se la lega non ha soglie. */
function scoreOf(points: number, bands: readonly GoalBand[]) {
  return bands.length > 0 ? String(fantapuntiToGoals(points, bands)) : decimal(points);
}

function verdict(points: number, other: number, bands: readonly GoalBand[]) {
  const mine = bands.length > 0 ? fantapuntiToGoals(points, bands) : points;
  const theirs = bands.length > 0 ? fantapuntiToGoals(other, bands) : other;
  return mine === theirs ? "N" : mine > theirs ? "V" : "P";
}

const VERDICT_LABEL = { V: "Vittoria", N: "Pareggio", P: "Sconfitta" } as const;

/** Chi gioca contro chi nella giornata scelta, con i gol, e il calendario della propria squadra. */
export function H2hFixtures({
  leagueId,
  matchday,
  live,
  onMatchday,
}: {
  leagueId: string;
  matchday: number;
  /** I punti provvisori della giornata in corso, per squadra; `null` se non è in corso. */
  live: ReadonlyMap<string, number> | null;
  onMatchday: (matchday: number) => void;
}) {
  const address = `/api/leagues/${leagueId}/fixtures?matchday=${matchday}`;
  const [loaded, setLoaded] = useState<Fixtures | null>(() => recall<Fixtures>(address));
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setVisible(PAGE);
    const kept = recall<Fixtures>(address);
    if (kept) setLoaded(kept);
    void fetch(address)
      .then(async (response) => {
        const body = await response.json() as Fixtures & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Sfide non disponibili.");
        remember(address, body);
        if (!cancelled) setLoaded(body);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(readableError(reason, "Sfide non disponibili."));
      });
    return () => {
      cancelled = true;
    };
  }, [address, attempt]);

  if (error) {
    return (
      <article className="card h2h">
        <p className="banner">{error}</p>
        <button className="ghost" type="button" onClick={() => setAttempt((current) => current + 1)}>Riprova</button>
      </article>
    );
  }
  // Mentre arriva la giornata scelta non si lascia a video quella di prima.
  if (!loaded || loaded.matchday !== matchday) {
    return <div className="skeleton skeleton-card" role="status" aria-label="Carico le sfide" />;
  }
  // Senza soglie gol il numero grande sono già i fantapunti: non si ripetono sotto i nomi.
  const bands = loaded.goalBands;
  const withLive = (side: H2hSide) => side.points ?? live?.get(side.id) ?? null;
  const liveAverage = (others: string[]) => (
    live && others.length > 0
      ? Math.round((others.reduce((sum, id) => sum + (live.get(id) ?? 0), 0) / others.length) * 100) / 100
      : null
  );
  // Chi non ha un avversario compare come gli altri, contro la media della giornata.
  const duels = [
    ...loaded.matches,
    ...loaded.alone.filter((item) => item.versusAverage).map((item) => ({
      home: item.team,
      away: { id: `media-${item.team.id}`, name: AVERAGE_RIVAL, points: item.average ?? liveAverage(item.others) },
    })),
  ];
  const resting = loaded.alone.filter((item) => !item.versusAverage);
  const ordered = [...duels].sort((left, right) => (
    Number(right.home.id === loaded.myTeamId || right.away.id === loaded.myTeamId)
    - Number(left.home.id === loaded.myTeamId || left.away.id === loaded.myTeamId)
  ));

  return (
    <article className="card h2h">
      <div className="gd-title">
        <h2>Sfide</h2>
        {live && loaded.duel ? <span className="h2h-live">in corso</span> : null}
      </div>
      {loaded.pending ? (
        <p className="small muted">Il calendario delle sfide nasce quando l&apos;admin di lega avvia il campionato.</p>
      ) : !loaded.duel ? <p className="small muted">In questa giornata non ci sono scontri diretti.</p> : (
        <>
          <ul className="h2h-list">
            {ordered.slice(0, visible).map(({ home, away }) => {
              const left = withLive(home);
              const right = withLive(away);
              const mine = home.id === loaded.myTeamId || away.id === loaded.myTeamId;
              const played = left !== null && right !== null;
              return (
                <li key={`${home.id}-${away.id}`} data-mine={mine}>
                  <span className="h2h-side">
                    <strong>{home.name}</strong>
                    {left !== null && bands.length > 0 ? <small>{decimal(left)}</small> : null}
                  </span>
                  <span className="h2h-score" aria-label={played ? `${scoreOf(left, bands)} a ${scoreOf(right, bands)}` : "da giocare"}>
                    {played ? `${scoreOf(left, bands)} – ${scoreOf(right, bands)}` : "–"}
                  </span>
                  <span className="h2h-side" data-away="true">
                    <strong>{away.name}</strong>
                    {right !== null && bands.length > 0 ? <small>{decimal(right)}</small> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {resting.map((item) => <p className="small muted" key={item.team.id}>Riposa {item.team.name}: prende 3 punti.</p>)}
          {ordered.length > visible ? (
            <button className="ghost" type="button" onClick={() => setVisible(visible + PAGE)}>
              Mostra altre {Math.min(PAGE, ordered.length - visible)}
            </button>
          ) : null}
        </>
      )}
      {loaded.mine.length > 0 ? (
        <details className="h2h-mine">
          <summary>Il tuo calendario</summary>
          <ul>
            {loaded.mine.map((week) => {
              const done = week.points !== null && week.opponentPoints !== null;
              const result = done ? verdict(week.points as number, week.opponentPoints as number, bands) : null;
              return (
                <li key={week.number}>
                  <button type="button" aria-current={week.number === matchday} onClick={() => onMatchday(week.number)}>
                    <span className="h2h-week">G{week.number}</span>
                    <span className="h2h-opponent">{week.opponent ?? "Riposo"}</span>
                    {done && week.opponent && result ? (
                      <span className="h2h-result" data-result={result} aria-label={VERDICT_LABEL[result]}>
                        {scoreOf(week.points as number, bands)} – {scoreOf(week.opponentPoints as number, bands)} <b>{result}</b>
                      </span>
                    ) : <span className="h2h-result" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </article>
  );
}
