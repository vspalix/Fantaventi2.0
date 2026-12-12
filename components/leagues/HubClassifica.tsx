"use client";

import { EmptyState } from "@/components/EmptyState";
import { InfoTip } from "@/components/InfoTip";
import { useShown } from "@/components/ShowMore";
import { cupCut, formatPoints } from "@/components/leagues/hub-helpers";
import { entryNote, isLongBoard } from "@/lib/screen-notes";
import type { LeagueHubData } from "@/lib/types";

function namedMatch(query: string, name: string, displayName: string) {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  return name.toLowerCase().includes(text) || displayName.toLowerCase().includes(text);
}

function MinePin({ rank, name, detail, points }: { rank: string; name: string; detail: string; points: string }) {
  return (
    <p className="mine-pin">
      <span>{rank}</span>
      <strong>{name}</strong>
      <small>{detail}</small>
      <b>{points}</b>
    </p>
  );
}

export function Classifica({
  board,
  setBoard,
  query,
  setQuery,
  roundLive,
  liveReady,
  standings,
  liveRows,
  mineId,
  waiting,
  firstRound,
  pendingStart,
  onLeague,
  onLineup,
  cup,
  onCup,
}: {
  board: "generale" | "live";
  setBoard: (board: "generale" | "live") => void;
  query: string;
  setQuery: (query: string) => void;
  roundLive: boolean;
  liveReady: boolean;
  standings: LeagueHubData["standings"];
  liveRows: LeagueHubData["liveStandings"];
  mineId: string | null;
  waiting: boolean;
  firstRound: number;
  pendingStart: boolean;
  onLeague: () => void;
  onLineup: () => void;
  cup: ReturnType<typeof cupCut>;
  onCup: () => void;
}) {
  // Prima del tabellone contano le prime della classifica di adesso, poi le qualificate vere.
  const qualified = new Set(cup ? (cup.seeds.length > 0 ? cup.seeds : standings.slice(0, cup.size).map((row) => row.fantasyTeamId)) : []);
  const searchable = isLongBoard(standings.length);
  const wanted = searchable ? query : "";
  const standingsView = standings.filter((row) => namedMatch(wanted, row.teamName, row.displayName));
  const liveView = liveRows.filter((row) => namedMatch(wanted, row.teamName, row.displayName));
  return (
    <section className="card board-card">
      <div className="board-tools">
        <div className="tabs" role="tablist" aria-label="Tipo di classifica">
          <button className="tab" type="button" data-active={board === "generale"} onClick={() => setBoard("generale")}>Generale</button>
          {roundLive && !pendingStart ? <button className="tab" type="button" data-active={board === "live"} onClick={() => setBoard("live")}>In diretta</button> : null}
        </div>
        {searchable ? <input aria-label="Cerca squadra o partecipante" placeholder="Cerca squadra" value={query} onChange={(event) => setQuery(event.target.value)} /> : null}
      </div>
      {board === "live" && roundLive && !pendingStart && !liveReady ? <p className="banner">Classifica in diretta non disponibile.</p> : null}
      {board === "live" && roundLive && !pendingStart ? <LiveTable rows={liveView} source={liveRows} mineId={mineId} /> : null}
      {board === "generale" || (board === "live" && (!roundLive || pendingStart)) ? (
        standings.length === 0 ? <EmptyState title="Classifica vuota">Nessuna squadra iscritta.</EmptyState>
          : pendingStart ? <EmptyState title="Campionato da avviare" action={<button className="primary" type="button" onClick={onLeague}>Vai alla lega</button>}>La classifica parte quando l&apos;admin di lega dà il via.</EmptyState>
          : waiting ? <EmptyState title={`In attesa della giornata ${firstRound}`} action={<button className="primary" type="button" onClick={onLineup}>Apri la formazione</button>}>I punti partono dopo la prima giornata calcolata.</EmptyState>
            : <StandingBoard rows={standingsView} source={standings} mineId={mineId} qualified={qualified} />
      ) : null}
      {cup && !pendingStart ? (
        <div className="cup-note">
          <p className="small muted">
            Classifica della regular season. Le {cup.size} squadre segnate {cup.seeds.length > 0 ? "sono in coppa" : "andrebbero in coppa"} (giornate {cup.from}–{cup.to}).
          </p>
          <button className="text-button" type="button" onClick={onCup}>Vedi il tabellone</button>
        </div>
      ) : null}
    </section>
  );
}

function StandingBoard({
  rows,
  source,
  mineId,
  qualified,
}: {
  rows: LeagueHubData["standings"];
  source: LeagueHubData["standings"];
  mineId: string | null;
  /** Le squadre in zona coppa. */
  qualified: ReadonlySet<string>;
}) {
  const leader = source.reduce((max, row) => Math.max(max, row.points), 0);
  const duels = source.some((row) => row.fantasy !== null);
  // In una classifica corta la propria riga si vede già, evidenziata.
  const mine = isLongBoard(source.length) ? source.find((row) => row.fantasyTeamId === mineId) ?? null : null;
  const { shown, more } = useShown(rows, 100);
  return (
    <>
      {mine ? <MinePin rank={`${mine.rank}°`} name={mine.teamName} detail={mine.displayName} points={formatPoints(mine.points)} /> : null}
      <div className="board-scroll">
        <table className="standings board">
          <thead>
            <tr>
              <th className="pin">Pos</th>
              <th className="pin pin-team">Squadra</th>
              <th>PT</th>
              {/* Accanto ai punti una sola colonna: quella che spiega la classifica. */}
              <th>{duels ? "Fanta" : "Dal 1°"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? <tr><td className="pin" colSpan={4}>Nessuna squadra con questo nome.</td></tr> : shown.map((row) => {
              const entry = entryNote(row);
              return (
                <tr key={row.fantasyTeamId} data-mine={row.fantasyTeamId === mineId} data-cup={qualified.has(row.fantasyTeamId) || undefined}>
                  <td className="pin">{row.rank}</td>
                  <td className="pin pin-team">
                    <strong>{row.teamName}</strong>
                    <span>{row.displayName}</span>
                    {entry ? <span className="board-entry">{entry}</span> : null}
                  </td>
                  <td className="board-pt">{formatPoints(row.points)}</td>
                  <td>{duels ? formatPoints(row.fantasy ?? 0) : row.points === leader ? "—" : formatPoints(row.points - leader)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {more}
      <p className="board-legend">
        <InfoTip label="Colonne classifica">PT è il punteggio in classifica.{duels ? " Fanta sono i fantapunti fatti dai calciatori: a parità di PT passa davanti chi ne ha di più." : " Dal 1° è quanto manca per raggiungere il primo."} Per chi è entrato a lega iniziata, sotto il nome ci sono la giornata di ingresso e i punti ricevuti dalla media delle altre squadre.</InfoTip>
      </p>
    </>
  );
}

function LiveTable({ rows, source, mineId }: { rows: LeagueHubData["liveStandings"]; source: LeagueHubData["liveStandings"]; mineId: string | null }) {
  const mine = isLongBoard(source.length) ? source.find((row) => row.fantasyTeamId === mineId) ?? null : null;
  const { shown, more } = useShown(rows, 100);
  return (
    <>
      {mine ? <MinePin rank={`${mine.rank}°`} name={mine.teamName} detail={mine.displayName} points={formatPoints(mine.points)} /> : null}
      <div className="board-scroll">
        <table className="standings board">
          <thead>
            <tr>
              <th className="pin">Pos</th>
              <th className="pin pin-team">Squadra</th>
              <th>PT</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td className="pin" colSpan={3}>Nessuna squadra con questo nome.</td></tr>
            ) : shown.map((row) => (
              <tr key={row.fantasyTeamId} data-mine={row.fantasyTeamId === mineId}>
                <td className="pin">{row.rank}</td>
                <td className="pin pin-team">
                  <strong>{row.teamName}</strong>
                  <span>{row.ratedPlayers !== null ? `${row.ratedPlayers}/11 con voto` : row.displayName}</span>
                </td>
                <td className="board-pt">{formatPoints(row.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}
