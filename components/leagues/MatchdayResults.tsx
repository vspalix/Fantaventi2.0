"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { InfoTip } from "@/components/InfoTip";
import { CompactLineup, type CompactPlayer } from "@/components/lineups/CompactLineup";
import { awaitingVotes, compactFromLive, LIVE_NOTE } from "@/lib/lineups/compact-sheet";
import { TeamDetail } from "@/components/scores/TeamDetail";
import type { ScoreAudit } from "@/lib/engine/score-audit";
import type { LeagueHubData, OpponentLineup } from "@/lib/types";
import { recall } from "@/lib/client-memory";
import { readableError } from "@/lib/feedback";
import { fetchOpponent } from "@/components/leagues/fetch-opponent";
import { fetchWeek, weekAddress, type CalendarWeek } from "@/components/leagues/fetch-week";
import { LiveDetails } from "@/components/leagues/LiveDetails";
import { H2hFixtures } from "@/components/leagues/H2hFixtures";
import { CupBracket } from "@/components/leagues/CupBracket";
import { cupWindow, hasHeadToHead, inLeagueRange, isDirectCup } from "@/lib/league-rules";
import { resultsGameweek, roundNote } from "@/lib/screen-notes";
import { formatNumber } from "@/lib/format-points";

/** Quante squadre alla volta: la classifica resta veloce anche con tantissimi iscritti. */
const PAGE = 50;

/** Il dettaglio di una squadra in una giornata calcolata. */
type Detail =
  | { state: "ok"; audit: ScoreAudit }
  | { state: "none" }
  | { state: "error"; text: string };

type Standing = LeagueHubData["partial"][number];

function points(value: number | null) {
  if (value == null) return "—";
  return formatNumber(value);
}

function fromSlots(opponent: OpponentLineup): { starters: CompactPlayer[]; bench: CompactPlayer[] } {
  const starter = (slot: OpponentLineup["slots"][number]): CompactPlayer => ({
    id: slot.playerId,
    name: slot.fullName,
    role: slot.role,
    club: slot.clubShort,
    vote: null,
    fanta: null,
    captain: slot.isCaptain,
    vice: slot.isVice,
    played: false,
    entered: false,
    events: [],
  });
  return {
    starters: opponent.slots.map(starter),
    bench: opponent.bench.map((player) => ({
      id: player.playerId,
      name: player.fullName,
      role: player.role,
      club: player.clubShort,
      vote: null,
      fanta: null,
      played: false,
      entered: false,
      events: [],
    })),
  };
}

/** La giornata chiesta da un link e se mostrare subito la propria formazione. */
export type Arrival = { round: number; openMine: boolean };

export function MatchdayResults({ hub, arrival, onArrived, onCup, preview = false }: {
  hub: LeagueHubData;
  /** La versione già vista della pagina: mostra ciò che ricorda e non chiede niente. */
  preview?: boolean;
  arrival: Arrival | null;
  onArrived: () => void;
  /** Apre tutto il tabellone della coppa. */
  onCup: () => void;
}) {
  // Le giornate future non hanno risultati: il menu si ferma a quella in corso.
  const focusNumber = hub.gameweeks.find((item) => item.id === hub.home.focusGameweekId)?.number ?? Number.POSITIVE_INFINITY;
  const weeks = [...hub.gameweeks].filter((item) => item.number <= focusNumber).sort((left, right) => left.number - right.number);
  /** Con cosa si apre la schermata: la giornata di un link, altrimenti quella in corso o l'ultima giocata. */
  const [first] = useState(() => {
    const linked = arrival ? weeks.find((item) => item.number === arrival.round) : undefined;
    const id = linked?.id ?? resultsGameweek(weeks, hub.home);
    const elsewhere = id !== null && id !== hub.selectedGameweekId;
    const kept = elsewhere ? recall<CalendarWeek>(weekAddress(hub.league.id, id)) : null;
    return { id, elsewhere, kept, waiting: elsewhere && !kept, openId: linked && arrival?.openMine ? "mine" : null };
  });
  const [week, setWeek] = useState<CalendarWeek | null>(first.kept);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Giornata di apertura non ancora arrivata: intanto non se ne mostra un'altra. */
  const [arriving, setArriving] = useState(first.waiting ? first.id : null);
  /** Cosa è aperto: «mine» per il riquadro in alto, altrimenti la squadra in classifica. */
  const [openId, setOpenId] = useState<string | null>(first.waiting ? null : first.openId);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const asked = useRef(new Set<string>());
  const [visible, setVisible] = useState(PAGE);
  const selectedId = week?.selectedGameweekId ?? hub.selectedGameweekId;
  const index = Math.max(0, weeks.findIndex((item) => item.id === (arriving ?? selectedId)));
  const current = weeks[index] ?? null;
  const opponents = week?.opponents ?? hub.opponents;
  const partial = week?.partial ?? hub.partial;
  const scored = current?.status === "scored" || current?.status === "final";
  // Nelle leghe grandi le schede degli altri non arrivano: il server dice se mancano i voti.
  const awaiting = week ? week.awaiting : hub.awaiting;
  const waiting = !scored && (awaiting ?? awaitingVotes(opponents.map((team) => team.sheet)));
  const cup = cupWindow(hub.league.rules, { from: hub.league.startMatchday, to: hub.league.endMatchday });
  /** Formazioni chieste una alla volta, per le leghe grandi. */
  const [lineups, setLineups] = useState<Record<string, OpponentLineup | string>>({});
  // Prima dei voti nessuno ha ancora punti né posizione: gli zeri non sono una classifica.
  const pointsById = new Map(partial.map((row) => [row.fantasyTeamId, waiting ? { ...row, points: null } : row]));
  // Chi non ha punti va in fondo: il suo posto in classifica non esiste.
  const place = (teamId: string) => {
    const row = pointsById.get(teamId);
    return row?.points == null ? Number.MAX_SAFE_INTEGER : row.rank;
  };
  const teams = [...opponents].sort((left, right) => (
    place(left.fantasyTeamId) - place(right.fantasyTeamId) || left.teamName.localeCompare(right.teamName, "it")
  ));
  const gameweekId = current?.id ?? "";
  const mine = teams.find((team) => team.isMine) ?? null;
  const mineIndex = teams.findIndex((team) => team.isMine);
  const mineStanding = mine ? pointsById.get(mine.fantasyTeamId) : undefined;
  const best = teams.length > 0 ? pointsById.get(teams[0].fantasyTeamId)?.points ?? null : null;
  const requested = useRef<typeof first | null>(first);
  /** L'ultima giornata chiesta: una risposta più vecchia non la sostituisce. */
  const asking = useRef<string | null>(null);
  const hubWeekId = useRef(hub.selectedGameweekId);
  const detailKey = (teamId: string) => `${gameweekId}:${teamId}`;
  /** I punti provvisori della giornata in corso, per le sfide e la coppa. */
  const livePoints = current && !scored && !waiting && current.id === hub.home.focusGameweekId && hub.home.phase === "live"
    ? new Map(partial.flatMap((row) => (row.points == null ? [] : [[row.fantasyTeamId, row.points] as [string, number]])))
    : null;

  async function loadDetail(teamId: string) {
    const key = detailKey(teamId);
    if (asked.current.has(key)) return;
    asked.current.add(key);
    try {
      const response = await fetch(`/api/leagues/${hub.league.id}/matchday?gameweekId=${gameweekId}&fantasyTeamId=${teamId}`);
      const body = await response.json() as ScoreAudit & { error?: string };
      if (response.status === 404) {
        setDetails((kept) => ({ ...kept, [key]: { state: "none" } }));
        return;
      }
      if (!response.ok) throw new Error(body.error ?? "Voti non disponibili.");
      setDetails((kept) => ({ ...kept, [key]: { state: "ok", audit: body } }));
    } catch (reason) {
      // Si potrà richiedere di nuovo.
      asked.current.delete(key);
      setDetails((kept) => ({ ...kept, [key]: { state: "error", text: readableError(reason, "Voti non disponibili.") } }));
    }
  }

  // Il dettaglio della propria squadra si prepara subito, così al tocco è già lì.
  const mineId = mine?.filed ? mine.fantasyTeamId : "";
  useEffect(() => {
    if (scored && gameweekId && mineId) void loadDetail(mineId);
    // loadDetail cambia a ogni disegno: contano solo giornata e squadra.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scored, gameweekId, mineId]);

  /** La riga della classifica appena toccata, da portare in cima allo schermo. */
  const justOpened = useRef<HTMLElement | null>(null);
  // Aprendo una formazione si chiude quella di prima: se stava sopra, lo schermo finirebbe
  // a metà di quella nuova. Si parte sempre dalla riga toccata, così si legge dall'alto.
  useLayoutEffect(() => {
    justOpened.current?.scrollIntoView({ block: "start" });
    justOpened.current = null;
  }, [openId]);

  function toggle(key: string, team: OpponentLineup, row: HTMLElement | null = null) {
    const opening = openId !== key;
    justOpened.current = opening ? row : null;
    setOpenId(opening ? key : null);
    // Per chi non ha schierato non c’è nulla da chiedere.
    if (opening && scored && team.filed) void loadDetail(team.fantasyTeamId);
    if (opening && !scored && team.deferred && team.filed && team.revealed) void loadLineup(team.fantasyTeamId);
  }

  function goToMine() {
    if (mineIndex < 0) return;
    if (mineIndex >= visible) setVisible(mineIndex + 10);
    window.setTimeout(() => {
      document.getElementById("gd-mine-row")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  async function loadLineup(teamId: string) {
    const key = detailKey(teamId);
    if (asked.current.has(`lineup:${key}`)) return;
    asked.current.add(`lineup:${key}`);
    try {
      const opponent = await fetchOpponent(hub.league.id, gameweekId, teamId);
      setLineups((kept) => ({ ...kept, [key]: opponent }));
    } catch (reason) {
      asked.current.delete(`lineup:${key}`);
      setLineups((kept) => ({ ...kept, [key]: readableError(reason, "Formazione non disponibile.") }));
    }
  }

  const detailFor = (team: OpponentLineup) => {
    const fetched = lineups[detailKey(team.fantasyTeamId)];
    if (!scored && team.deferred && team.filed && team.revealed && typeof fetched !== "object") {
      return fetched ? (
        <div className="stack gd-loading">
          <p className="banner">{fetched}</p>
          <button className="ghost" type="button" onClick={() => void loadLineup(team.fantasyTeamId)}>Riprova</button>
        </div>
      ) : (
        <div className="stack gd-loading" role="status" aria-label="Carico la formazione">
          <div className="skeleton skeleton-card" />
        </div>
      );
    }
    return (
      <TeamBlock
        opponent={typeof fetched === "object" ? fetched : team}
        scored={Boolean(scored)}
        waiting={waiting}
        detail={details[detailKey(team.fantasyTeamId)] ?? null}
        onRetry={() => void loadDetail(team.fantasyTeamId)}
      />
    );
  };

  useEffect(() => {
    if (hubWeekId.current === hub.selectedGameweekId) return;
    hubWeekId.current = hub.selectedGameweekId;
    asking.current = null;
    setWeek(null);
    setOpenId(null);
    setVisible(PAGE);
  }, [hub.selectedGameweekId]);

  /** `again` richiede anche la giornata già a schermo, per aggiornarla. */
  async function choose(gameweekId: string, open: string | null = null, again = false) {
    if (!gameweekId || (gameweekId === selectedId && !again) || pending) return;
    // Una giornata già vista (o quella arrivata con la pagina) compare subito e intanto si aggiorna.
    const kept = recall<CalendarWeek>(weekAddress(hub.league.id, gameweekId));
    const shown = Boolean(kept) || gameweekId === hub.selectedGameweekId;
    asking.current = gameweekId;
    setError(null);
    setOpenId(null);
    if (shown) {
      setWeek(kept);
      setVisible(PAGE);
      setOpenId(open);
      setArriving(null);
    } else {
      setPending(true);
    }
    try {
      const calendar = await fetchWeek(hub.league.id, gameweekId);
      if (asking.current !== gameweekId) return;
      setWeek(calendar);
      if (!shown) {
        setVisible(PAGE);
        setOpenId(open);
      }
    } catch (reason) {
      if (asking.current === gameweekId) setError(readableError(reason, "Giornata non disponibile."));
    } finally {
      if (!shown) {
        setArriving(null);
        setPending(false);
      }
    }
  }

  // La giornata di apertura (o quella di un link, per esempio dai pallini della Home) si chiede una volta sola.
  useEffect(() => {
    const target = requested.current;
    requested.current = null;
    if (arrival) onArrived();
    // Chi arriva per vedere la propria formazione parte dal suo riquadro, in cima.
    if (target?.openId) window.scrollTo(0, 0);
    if (target?.elsewhere && target.id && !preview) void choose(target.id, target.openId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="stack">
      <div className="gw-stepper">
        <button
          className="ghost"
          type="button"
          aria-label="Giornata precedente"
          disabled={pending || Boolean(arriving) || index <= 0}
          onClick={() => { const previous = weeks[index - 1]; if (previous) void choose(previous.id); }}
        >
          ‹
        </button>
        <select
          aria-label="Giornata"
          value={current?.id ?? ""}
          disabled={pending || Boolean(arriving) || weeks.length === 0}
          onChange={(event) => void choose(event.target.value)}
        >
          {weeks.map((item) => (
            <option key={item.id} value={item.id}>
              Giornata {item.number}{roundNote(item.id === hub.home.focusGameweekId, hub.home.phase)}
            </option>
          ))}
        </select>
        <button
          className="ghost"
          type="button"
          aria-label="Giornata successiva"
          disabled={pending || Boolean(arriving) || index >= weeks.length - 1}
          onClick={() => { const next = weeks[index + 1]; if (next) void choose(next.id); }}
        >
          ›
        </button>
      </div>
      {error ? <p className="banner">{error}</p> : null}

      {arriving ? (
        <div className="stack gd-loading" role="status" aria-label="Carico la giornata" aria-busy="true">
          <div className="skeleton skeleton-card" />
          <div className="skeleton skeleton-card" />
        </div>
      ) : (
        <>
          {mine ? (
            <article className="card gd-mine">
              <p className="gd-kicker">La tua squadra</p>
              {/* Senza punti non c'è ancora una posizione: restano nome e spiegazione. */}
              <div className="gd-mine-row">
                {mineStanding?.points != null ? (
                  <span className="gd-place">
                    <strong>{mineStanding.rank}°</strong>
                    <small>su {teams.length}</small>
                  </span>
                ) : null}
                <span className="gd-mine-name">
                  <strong>{mine.teamName}</strong>
                  <small>{waiting ? "In attesa dei voti" : mineNote(mineStanding, best, Boolean(scored))}</small>
                </span>
                {mineStanding?.points != null ? (
                  <span className="gd-mine-points">
                    <strong>{points(mineStanding.points)}</strong>
                    <small>fantapunti</small>
                  </span>
                ) : null}
              </div>
              <button className="ghost gd-open" type="button" aria-expanded={openId === "mine"} onClick={() => toggle("mine", mine)}>
                {openId === "mine" ? "Chiudi il dettaglio" : "Vedi il dettaglio"}
              </button>
              {openId === "mine" ? detailFor(mine) : null}
            </article>
          ) : null}

          {current && cup && inLeagueRange(cup, current.number) ? (
            <CupBracket
              key={current.number}
              leagueId={hub.league.id}
              matchday={current.number}
              live={livePoints ? { matchday: current.number, points: livePoints } : null}
              onOpenAll={onCup}
            />
          ) : current && hasHeadToHead(hub.league.rules) ? (
            <H2hFixtures
              leagueId={hub.league.id}
              matchday={current.number}
              live={livePoints}
              onMatchday={(number) => {
                const target = weeks.find((item) => item.number === number);
                if (target) void choose(target.id);
              }}
            />
          ) : null}

          <article className="card gd-ranking">
            <div className="gd-title">
              <h2>Classifica di giornata</h2>
              <InfoTip label="Classifica di giornata">Posizione e punti di questa giornata. Tocca una squadra per vedere formazione, voti e bonus.</InfoTip>
              {mineIndex >= 0 && teams.length > 8 ? (
                <button className="text-button" type="button" onClick={goToMine}>Vai alla mia posizione</button>
              ) : null}
            </div>
            {teams.length === 0 ? <p className="small muted">Nessuna squadra iscritta.</p> : (
              <div className="cal-teams">
                {teams.slice(0, visible).map((team) => {
                  const open = openId === team.fantasyTeamId;
                  return (
                    <div className="gd-team" key={team.fantasyTeamId} id={team.isMine ? "gd-mine-row" : undefined}>
                      <TeamRow
                        team={team}
                        standing={pointsById.get(team.fantasyTeamId)}
                        open={open}
                        onOpen={(row) => toggle(team.fantasyTeamId, team, row)}
                      />
                      {open ? detailFor(team) : null}
                    </div>
                  );
                })}
              </div>
            )}
            {teams.length > visible ? (
              <button className="ghost" type="button" onClick={() => setVisible(visible + PAGE)}>
                Mostra altre {Math.min(PAGE, teams.length - visible)}
              </button>
            ) : null}
          </article>
          {hub.home.phase === "live" && current && current.id === hub.home.focusGameweekId
            ? <LiveDetails leagueId={hub.league.id} gameweekId={current.id} ranked={!isDirectCup(hub.league.rules)} />
            : null}
        </>
      )}
    </section>
  );
}

function mineNote(standing: Standing | undefined, best: number | null, scored: boolean) {
  if (standing?.points == null) return "I punti arrivano quando la giornata è calcolata.";
  const gap = best == null ? 0 : best - standing.points;
  const where = gap <= 0 ? "Primo posto di giornata" : `${points(gap)} dal primo`;
  return scored ? where : `${where} · provvisorio`;
}

function TeamRow({
  team,
  standing,
  open,
  onOpen,
}: {
  team: OpponentLineup;
  standing: { rank: number; points: number | null } | undefined;
  open: boolean;
  onOpen: (row: HTMLElement | null) => void;
}) {
  return (
    <button className="cal-team" type="button" aria-expanded={open} data-open={open} data-mine={team.isMine} onClick={(event) => onOpen(event.currentTarget.parentElement)}>
      <span className="cal-rank">{standing?.points == null ? "–" : `${standing.rank}°`}</span>
      <span className="cal-name">
        <strong>{team.teamName}</strong>
        <span>{[team.displayName, team.isMine ? "la tua" : ""].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="cal-points">{points(standing?.points ?? null)}</span>
      <span className="cal-chevron" aria-hidden="true">›</span>
    </button>
  );
}

function TeamBlock({
  opponent,
  scored,
  waiting,
  detail,
  onRetry,
}: {
  opponent: OpponentLineup;
  scored: boolean;
  /** Nessun voto ancora arrivato in tutta la giornata. */
  waiting: boolean;
  detail: Detail | null;
  onRetry: () => void;
}) {
  if (!opponent.filed || detail?.state === "none") return <p className="small muted cal-note">Non ha schierato.</p>;
  if (!opponent.revealed) return <p className="small muted cal-note">La formazione si apre alla deadline.</p>;
  if (scored) {
    if (!detail) {
      return (
        <div className="stack gd-loading" role="status" aria-label="Carico il dettaglio">
          <div className="skeleton skeleton-card" />
          <div className="skeleton skeleton-card" />
        </div>
      );
    }
    if (detail.state === "error") {
      return (
        <div className="stack gd-loading">
          <p className="banner">{detail.text}</p>
          <button className="ghost" type="button" onClick={onRetry}>Riprova</button>
        </div>
      );
    }
    return <TeamDetail audit={detail.audit} />;
  }
  const live = opponent.sheet;
  const rows = live ? compactFromLive(live) : fromSlots(opponent);
  return (
    <div className="cal-lineup">
      {opponent.office ? <p className="small muted">Formazione d&apos;ufficio: non salvata in tempo.</p> : null}
      <CompactLineup starters={rows.starters} bench={rows.bench} empty="—" />
      {live ? (
        <>
          <p className="small">Totale in diretta: <strong>{points(waiting ? null : live.partialTotal)}</strong></p>
          {live.penalty != null ? (
            <p className="small muted">In questa lega chi non salva la formazione prende la penalità: {points(live.penalty)} punti.</p>
          ) : null}
          <p className="small muted">{LIVE_NOTE}</p>
        </>
      ) : (
        <p className="small muted">I voti compaiono quando la giornata è calcolata.</p>
      )}
    </div>
  );
}
