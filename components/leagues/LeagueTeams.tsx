"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BackLink } from "@/components/leagues/BackLink";
import { EmptyState } from "@/components/EmptyState";
import { Pitch } from "@/components/leagues/Pitch";
import { useShown } from "@/components/ShowMore";
import { TeamBadge } from "@/components/TeamBadge";
import { countRoles, inferFormation } from "@/lib/formations";
import { readableError } from "@/lib/feedback";
import { ROLE_LABEL, type CatalogPlayer, type LeagueHubData, type LeagueSquad, type OpponentLineup, type PlayerRole } from "@/lib/types";

const ROLE_LETTER: Record<PlayerRole, string> = { GK: "P", DEF: "D", MID: "C", FWD: "A" };
/** Oltre queste squadre serve cercarle per nome. */
const SEARCH_FROM = 20;

/** La formazione proposta a chi non l'ha ancora salvata, presa da una giornata precedente. */
export type Carried = { from: number; pick: LeagueHubData["lineup"]; roster: CatalogPlayer[] };

/** Tutte le squadre della lega; toccandone una si vedono la sua formazione e la sua rosa. */
export function LeagueTeams({
  leagueId,
  leagueName,
  teams,
  teamId,
  gameweeks,
  gameweekId,
  revealed,
  pending,
  carried,
  load,
  onTeam,
  onBack,
  onWeek,
}: {
  leagueId: string;
  leagueName: string;
  teams: OpponentLineup[];
  /** La squadra aperta; null mostra l'elenco. */
  teamId: string | null;
  gameweeks: LeagueHubData["gameweeks"];
  gameweekId: string | null;
  revealed: boolean;
  pending: boolean;
  carried: Carried | null;
  /** Nelle leghe grandi le formazioni degli altri si chiedono una alla volta. */
  load: (fantasyTeamId: string) => Promise<OpponentLineup>;
  onTeam: (teamId: string | null) => void;
  onBack: () => void;
  onWeek: (gameweekId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase("it");
  const sorted = [...teams].sort((left, right) => Number(right.isMine) - Number(left.isMine) || left.teamName.localeCompare(right.teamName, "it"));
  const found = needle ? sorted.filter((team) => `${team.teamName} ${team.displayName}`.toLocaleLowerCase("it").includes(needle)) : sorted;
  const { shown, more } = useShown(found, 50);
  const team = teamId ? teams.find((item) => item.fantasyTeamId === teamId) ?? null : null;
  const week = gameweeks.find((item) => item.id === gameweekId) ?? null;

  if (team) {
    return (
      <TeamPage
        key={team.fantasyTeamId}
        leagueId={leagueId}
        team={team}
        gameweeks={gameweeks}
        week={week}
        pending={pending}
        carried={team.isMine ? carried : null}
        load={load}
        onBack={() => onTeam(null)}
        onWeek={onWeek}
      />
    );
  }

  return (
    <section className="stack">
      <header>
        <BackLink label={leagueName} onClick={onBack} />
        <h1 className="section-title">Squadre</h1>
        {revealed ? null : <p className="small muted">Le formazioni degli altri si aprono all&apos;inizio della giornata.</p>}
      </header>
      {teams.length > SEARCH_FROM ? (
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cerca una squadra o un giocatore" aria-label="Cerca una squadra" />
      ) : null}
      {teams.length === 0 ? (
        <EmptyState title="Nessuna squadra">
          Non c&apos;è ancora nessuno in questa lega. Invita con il codice dalla pagina della lega.
        </EmptyState>
      ) : (
        <div className="card lega-rows">
          {shown.map((item) => (
            <button className="lega-row" type="button" key={item.fantasyTeamId} data-mine={item.isMine} onClick={() => onTeam(item.fantasyTeamId)}>
              <span className="lega-ico" aria-hidden="true">{item.teamName.trim().charAt(0).toUpperCase()}</span>
              <span className="lega-text">
                <strong>{item.teamName}</strong>
                <small>{[item.displayName, item.isMine ? "la tua" : ""].filter(Boolean).join(" · ")}</small>
              </span>
              <span className="lega-go" aria-hidden="true">›</span>
            </button>
          ))}
          {found.length === 0 ? <p className="small muted">Nessuna squadra con questo nome.</p> : null}
        </div>
      )}
      {more}
    </section>
  );
}

function TeamPage({
  leagueId,
  team,
  gameweeks,
  week,
  pending,
  carried,
  load,
  onBack,
  onWeek,
}: {
  leagueId: string;
  team: OpponentLineup;
  gameweeks: LeagueHubData["gameweeks"];
  week: LeagueHubData["gameweeks"][number] | null;
  pending: boolean;
  carried: Carried | null;
  load: (fantasyTeamId: string) => Promise<OpponentLineup>;
  onBack: () => void;
  onWeek: (gameweekId: string) => void;
}) {
  const [pane, setPane] = useState<"formazione" | "rosa">("formazione");
  const index = gameweeks.findIndex((item) => item.id === week?.id);
  const step = (move: number) => {
    const target = gameweeks[index + move];
    if (target) onWeek(target.id);
  };
  return (
    <section className="stack">
      <header>
        <BackLink label="Squadre" onClick={onBack} />
        <h1 className="section-title">{team.teamName}</h1>
        <p className="small muted">{[team.displayName, team.isMine ? "la tua" : ""].filter(Boolean).join(" · ")}</p>
      </header>
      <div className="hub-seg" role="group" aria-label="Cosa vedere">
        <button type="button" aria-pressed={pane === "formazione"} onClick={() => setPane("formazione")}>Formazione</button>
        <button type="button" aria-pressed={pane === "rosa"} onClick={() => setPane("rosa")}>Rosa</button>
      </div>
      <div className="gw-stepper">
        <button className="ghost" type="button" aria-label="Giornata precedente" disabled={pending || index <= 0} onClick={() => step(-1)}>‹</button>
        <select aria-label="Giornata" value={week?.id ?? ""} disabled={pending || gameweeks.length === 0} onChange={(event) => onWeek(event.target.value)}>
          {gameweeks.map((item) => <option key={item.id} value={item.id}>Giornata {item.number}</option>)}
        </select>
        <button className="ghost" type="button" aria-label="Giornata successiva" disabled={pending || index < 0 || index >= gameweeks.length - 1} onClick={() => step(1)}>›</button>
      </div>
      {pending ? <div className="skeleton skeleton-card" role="status" aria-label="Carico la giornata" />
        : pane === "formazione"
          ? <TeamLineup key={`${week?.id}:${team.fantasyTeamId}`} team={team} carried={carried} load={load} />
          : <TeamRoster key={`${week?.number}:${team.fantasyTeamId}`} leagueId={leagueId} team={team} gameweek={week?.number ?? null} />}
    </section>
  );
}

/** La formazione di una squadra; nelle leghe grandi arriva quando la si apre. */
function TeamLineup({ team, carried, load }: { team: OpponentLineup; carried: Carried | null; load: (fantasyTeamId: string) => Promise<OpponentLineup> }) {
  const wanted = Boolean(team.deferred && team.filed && team.revealed);
  const [loaded, setLoaded] = useState<OpponentLineup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    setError(null);
    load(team.fantasyTeamId)
      .then((found) => { if (!cancelled) setLoaded(found); })
      .catch((reason: unknown) => { if (!cancelled) setError(readableError(reason, "Formazione non disponibile.")); });
    return () => { cancelled = true; };
    // `load` cambia a ogni disegno: contano la squadra e i tentativi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, team.fantasyTeamId, attempt]);

  if (wanted && !loaded) {
    return error ? (
      <>
        <p className="banner">{error}</p>
        <button className="ghost" type="button" onClick={() => setAttempt(attempt + 1)}>Riprova</button>
      </>
    ) : <div className="skeleton skeleton-card" role="status" aria-label="Carico la formazione" />;
  }
  return <FormationCard opponent={loaded ?? team} carried={carried} />;
}

function FormationCard({ opponent, carried }: { opponent: OpponentLineup; carried: Carried | null }) {
  const savedPlayers = opponent.slots.map((slot) => ({
    id: slot.playerId,
    fullName: slot.fullName,
    role: slot.role,
    clubShort: slot.clubShort,
  }));
  const carriedPlayers = carried
    ? carried.pick.playerIds
      .map((playerId) => carried.roster.find((player) => player.id === playerId))
      .filter((player): player is CatalogPlayer => Boolean(player))
      .map((player) => ({
        id: player.id,
        fullName: player.fullName,
        role: player.role,
        clubShort: player.clubShort,
      }))
    : [];
  const useCarried = !opponent.filed && carriedPlayers.length > 0;
  const players = useCarried ? carriedPlayers : savedPlayers;
  const playerIds = players.map((player) => player.id);
  const formation = inferFormation(countRoles(players, playerIds));
  const captainId = useCarried
    ? carried?.pick.captainId ?? null
    : opponent.slots.find((slot) => slot.isCaptain)?.playerId ?? null;
  const viceId = useCarried
    ? carried?.pick.viceId ?? null
    : opponent.slots.find((slot) => slot.isVice)?.playerId ?? null;
  const bench = useCarried
    ? (carried?.pick.benchIds ?? [])
      .map((playerId) => carried?.roster.find((player) => player.id === playerId))
      .filter((player): player is CatalogPlayer => Boolean(player))
      .map((player) => ({ id: player.id, fullName: player.fullName, role: player.role, clubShort: player.clubShort }))
    : opponent.bench.map((player) => ({
      id: player.playerId,
      fullName: player.fullName,
      role: player.role,
      clubShort: player.clubShort,
    }));
  return (
    <article className="panel formation-card">
      {useCarried ? (
        <p className="small muted">Ultima formazione salvata, giornata {carried?.from}. Non ancora confermata per questa giornata.</p>
      ) : null}
      {opponent.office ? <p className="small muted">Formazione d&apos;ufficio: non salvata in tempo.</p> : null}
      {!opponent.filed && !useCarried ? <p>Non schierata.</p> : !opponent.revealed && !useCarried ? (
        <p>Schierata. I nomi si vedono all&apos;inizio della giornata.</p>
      ) : (
        <>
          <Pitch
            compact
            formation={formation}
            players={players}
            playerIds={playerIds}
            captainId={captainId}
            viceId={viceId}
            editable={false}
          />
          {bench.length === 0 ? <p className="small muted">Panchina vuota.</p> : (
            <ol className="bench-order">
              {bench.map((player, index) => (
                <li key={player.id}>
                  {index + 1}. <TeamBadge teamName={player.clubShort} /> {player.fullName}
                  <span className="small muted"> · {ROLE_LABEL[player.role]} · {player.clubShort}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </article>
  );
}

function TeamRoster({ leagueId, team, gameweek }: { leagueId: string; team: OpponentLineup; gameweek: number | null }) {
  const [squad, setSquad] = useState<LeagueSquad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError(null);
    void fetch(`/api/leagues/${leagueId}/squads?gameweek=${gameweek ?? ""}&team=${team.fantasyTeamId}`)
      .then(async (response) => {
        const body = await response.json() as { squads?: LeagueSquad[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Rosa non disponibile.");
        const found = body.squads?.find((item) => item.fantasyTeamId === team.fantasyTeamId);
        if (!found) throw new Error("Rosa non disponibile.");
        if (!cancelled) setSquad(found);
      })
      .catch((reason: unknown) => { if (!cancelled) setError(readableError(reason, "Rosa non disponibile.")); });
    return () => { cancelled = true; };
  }, [leagueId, team.fantasyTeamId, gameweek, attempt]);

  if (error) {
    return (
      <>
        <p className="banner">{error}</p>
        <button className="ghost" type="button" onClick={() => setAttempt(attempt + 1)}>Riprova</button>
      </>
    );
  }
  if (!squad) return <div className="skeleton skeleton-card" role="status" aria-label="Carico la rosa" />;
  return (
    <>
      {squad.players.length === 0 ? <p className="small muted">In questa giornata la rosa non risulta salvata.</p> : null}
      {(["GK", "DEF", "MID", "FWD"] as PlayerRole[]).map((role) => {
        const rows = squad.players.filter((player) => player.role === role);
        if (rows.length === 0) return null;
        return (
          <section className="rosa-role rosa-role-card" key={role}>
            <h2><span className="role-chip" data-role={role} aria-hidden="true">{ROLE_LETTER[role]}</span>{ROLE_LABEL[role]}<small>{rows.length}</small></h2>
            {rows.map((player) => (
              <p className="rosa-line" key={player.id}><TeamBadge teamName={player.clubShort} /><strong>{player.fullName}</strong><span>{player.clubShort}</span></p>
            ))}
          </section>
        );
      })}
      {team.isMine ? <Link className="ghost" href="/rosa">Vai alla tua squadra</Link> : null}
    </>
  );
}
