"use client";

import { useEffect, useRef, useState } from "react";
import { InfoTip } from "@/components/InfoTip";
import { HubHeader } from "@/components/leagues/HubHeader";
import { Classifica } from "@/components/leagues/HubClassifica";
import { LeagueBoard } from "@/components/leagues/LeagueBoard";
import { LeagueLanding } from "@/components/leagues/LeagueLanding";
import { LeagueSettingsTab } from "@/components/leagues/LeagueSettingsTab";
import { LeagueTeams } from "@/components/leagues/LeagueTeams";
import { LineupModals } from "@/components/leagues/LineupModals";
import { LineupTab } from "@/components/leagues/LineupTab";
import { MatchdayResults, type Arrival } from "@/components/leagues/MatchdayResults";
import { CupBracket } from "@/components/leagues/CupBracket";
import { MyPagelle } from "@/components/leagues/MyPagelle";
import { cupCut, cupLive, readJson } from "@/components/leagues/hub-helpers";
import { fetchOpponent } from "@/components/leagues/fetch-opponent";
import { fetchWeek } from "@/components/leagues/fetch-week";
import { useLeagueAdmin } from "@/components/leagues/useLeagueAdmin";
import { useLineupEditor } from "@/components/leagues/useLineupEditor";
import { usePlayerForm } from "@/components/players/usePlayerForm";
import { RegulationPanel } from "@/components/rules/RegulationView";
import { hubTabOf, isHubTab, LEAGUE_TAB_EVENT, type HubTab } from "@/lib/hub-tabs";
import { awaitsStart, isDirectCup } from "@/lib/league-rules";
import { readableError } from "@/lib/feedback";
import { rememberHub } from "@/lib/hub-memory";
import type { LeagueHubData } from "@/lib/types";
import { firstCountedMatchday, resultsGameweek } from "@/lib/screen-notes";

/**
 * La pagina di una lega: tiene lo stato comune (la lega, la scheda aperta, avvisi)
 * e mostra la scheda scelta. Ogni scheda sta nel suo file, in questa cartella.
 */
export function LeagueHub({
  initial,
  allowTestFill = false,
  hostMode = false,
  initialTab = "home",
  initialRound,
  initialOpenMine = false,
  initialTeam = null,
  preview = false,
}: {
  initial: LeagueHubData;
  allowTestFill?: boolean;
  hostMode?: boolean;
  initialTab?: HubTab;
  /** Giornata da mostrare in «Risultati di giornata» quando si arriva da un link. */
  initialRound?: number;
  /** Con quella giornata si apre subito anche la propria formazione (pallini della Home). */
  initialOpenMine?: boolean;
  /** La squadra da aprire in «Squadre», quando l'indirizzo la nomina. */
  initialTeam?: string | null;
  /** La versione già vista, mostrata mentre arriva quella nuova: non chiede e non scrive niente. */
  preview?: boolean;
}) {
  const [hub, setHub] = useState(initial);
  const [tab, setTab] = useState<HubTab>(initialTab);
  /** Vale una volta sola: tornando su «Calendario» si rivede la giornata abituale. */
  const [arrival, setArrival] = useState<Arrival | null>(
    initialRound === undefined ? null : { round: initialRound, openMine: initialOpenMine },
  );
  const shownTab = hubTabOf(tab);
  const [teamId, setTeamId] = useState<string | null>(initialTeam);
  const [board, setBoard] = useState<"generale" | "live">("generale");
  const [boardQuery, setBoardQuery] = useState("");
  const roundLive = hub.home.phase === "live";
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const flight = useRef(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (preview) return;
    void fetch("/api/active-league", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leagueId: initial.league.id }),
    });
  }, [initial.league.id, preview]);

  // Si tiene la giornata con cui la pagina si apre, non quelle sfogliate dopo.
  useEffect(() => {
    if (!preview && hub.selectedGameweekId === initial.selectedGameweekId) rememberHub(hub);
  }, [hub, initial.selectedGameweekId, preview]);



  // L'ultima giornata giocata si prepara subito: aprendo i Risultati è già lì.
  const resultsId = resultsGameweek(hub.gameweeks, hub.home);
  useEffect(() => {
    if (preview || !resultsId || resultsId === hub.selectedGameweekId) return;
    // Un errore qui non si mostra: i Risultati richiedono la giornata e lo dicono loro.
    void fetchWeek(hub.league.id, resultsId).catch(() => {});
  }, [hub.league.id, hub.selectedGameweekId, resultsId, preview]);

  const selected = hub.gameweeks.find((gameweek) => gameweek.id === hub.selectedGameweekId) ?? null;
  const mineId = hub.opponents.find((opponent) => opponent.isMine)?.fantasyTeamId ?? null;


  useEffect(() => {
    function onTab(event: Event) {
      const nextTab = (event as CustomEvent<string>).detail;
      if (!isHubTab(nextTab)) return;
      setTab(hubTabOf(nextTab));
      setTeamId(new URLSearchParams(window.location.search).get("squadra"));
    }
    function onPop() {
      const query = new URLSearchParams(window.location.search);
      setTab(hubTabOf(query.get("tab")));
      setTeamId(query.get("squadra"));
    }
    window.addEventListener(LEAGUE_TAB_EVENT, onTab);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener(LEAGUE_TAB_EVENT, onTab);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  const next = hub.gameweeks.find((gameweek) => gameweek.isNext) ?? null;

  // Mentre la pagina arrivava si può aver toccato un'altra voce del menu: vale l'indirizzo.
  useEffect(() => {
    if (preview) return;
    const query = new URLSearchParams(window.location.search);
    const wanted = hubTabOf(query.get("tab"));
    if (wanted === hubTabOf(initialTab)) return;
    setTab(wanted);
    setTeamId(query.get("squadra"));
    // Solo alla prima comparsa: dopo seguono i tocchi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const countdownOpen = hub.home.phase === "countdown"
    && Boolean(hub.home.deadlineAt)
    && new Date(hub.home.deadlineAt ?? 0).getTime() > now;
  const selectedStarted = Boolean(
    selected
    && selected.status !== "scored"
    && selected.status !== "final"
    && (
      selected.locked
      || new Date(selected.deadlineAt).getTime() <= now
      || (hub.home.phase === "live" && hub.home.gameweekNumber === selected.number)
    ),
  );
  const canEdit = hub.editable && countdownOpen && !selectedStarted;
  const playerForm = usePlayerForm(!preview && shownTab === "formazione" && canEdit);
  // Partite e indisponibili valgono solo se parlano della giornata che si sta schierando.
  const weekForm = playerForm && selected && playerForm.matchday === selected.number ? playerForm : null;

  const lineup = useLineupEditor({
    initial,
    hub,
    setHub,
    preview,
    canEdit,
    selected,
    weekForm,
    allowTestFill,
    pending,
    setPending,
    setError,
    setMessage,
    flight,
  });
  const { applyHub } = lineup;
  const admin = useLeagueAdmin({ leagueId: hub.league.id, applyHub, setPending, setError, setMessage, flight });

  useEffect(() => {
    if (!roundLive && board === "live") setBoard("generale");
  }, [roundLive, board]);

  useEffect(() => {
    if (hub.home.phase !== "countdown" || !hub.home.deadlineAt) return;
    const remaining = new Date(hub.home.deadlineAt).getTime() - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining + 250);
    // Sul telefono il conto alla rovescia si ferma in background: al rientro si ricontrolla l'ora.
    const wake = () => setNow(Date.now());
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [hub.home.phase, hub.home.deadlineAt]);


  async function openGameweek(gameweekId: string, stay?: HubTab) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const body = await readJson<{ hub: LeagueHubData }>(
        await fetch(`/api/leagues/${hub.league.id}/hub?gameweek=${gameweekId}`),
      );
      applyHub(body.hub);
      setTab((current) => stay ?? (current === "squadre" || current === "risultati" ? current : "formazione"));
    } catch (reason) {
      setError(readableError(reason, "Giornata non disponibile."));
    } finally {
      setPending(false);
    }
  }

  /** Cambia pagina dentro la lega: l'indirizzo segue, così il tasto indietro funziona. */
  function go(next: HubTab, team: string | null = null) {
    const query = new URLSearchParams();
    if (next !== "home") query.set("tab", next);
    if (team) query.set("squadra", team);
    const text = query.toString();
    window.history.pushState(null, "", `/leghe/${hub.league.id}${text ? `?${text}` : ""}`);
    setTab(next);
    setTeamId(team);
    window.dispatchEvent(new CustomEvent(LEAGUE_TAB_EVENT, { detail: next }));
    window.scrollTo(0, 0);
  }

  return (
    <div className="stack">
      <HubHeader shownTab={shownTab} hub={hub} selected={selected} canEdit={canEdit} onHome={() => go("home")} />
      {/* Solo in «Impostazioni lega», dove serve: nelle altre schede era un riquadro ripetuto. */}
      {hostMode && hub.league.platformOverride && shownTab === "lega" ? (
        <p className="banner">Super admin <InfoTip label="Vista super admin">Puoi cambiare regole e admin di questa lega. Il Collaudo resta la correzione dei tabellini di stagione.</InfoTip></p>
      ) : null}
      {error ? <p className="banner">{error}</p> : null}
      {message ? <p className="banner ok">{message}</p> : null}
      {shownTab === "bacheca" ? <LeagueBoard leagueId={hub.league.id} /> : null}
      {shownTab === "home" ? <LeagueLanding league={hub.league} needsRoster={mineId !== null && hub.roster.length === 0} onOpen={go} onChanged={admin.reloadHub} /> : null}

      {shownTab === "squadre" ? (
        <LeagueTeams
          leagueId={hub.league.id}
          leagueName={hub.league.name}
          teams={hub.opponents}
          teamId={teamId}
          gameweeks={hub.gameweeks}
          gameweekId={hub.selectedGameweekId}
          revealed={hub.revealOpponents}
          pending={pending}
          carried={hub.lineupOrigin === "previous" && hub.carriedFromMatchday ? {
            from: hub.carriedFromMatchday,
            pick: hub.lineup,
            roster: hub.roster,
          } : null}
          load={(fantasyTeamId) => fetchOpponent(hub.league.id, hub.selectedGameweekId ?? "", fantasyTeamId)}
          onTeam={(team) => go("squadre", team)}
          onBack={() => go("home")}
          onWeek={(gameweekId) => void openGameweek(gameweekId, "squadre")}
        />
      ) : null}

      {shownTab === "formazione" ? (
        <LineupTab
          hub={hub}
          editor={lineup}
          selected={selected}
          selectedStarted={selectedStarted}
          canEdit={canEdit}
          countdownOpen={countdownOpen}
          next={next}
          pending={pending}
          allowTestFill={allowTestFill}
        />
      ) : null}

      {shownTab === "pagelle" ? (
        <MyPagelle
          key={hub.league.id}
          leagueId={hub.league.id}
          weeks={hub.gameweeks.filter((week) => week.status === "scored" || week.status === "final")}
          teamName={hub.opponents.find((team) => team.isMine)?.teamName ?? ""}
          fantasyTeamId={hub.opponents.find((team) => team.isMine)?.fantasyTeamId ?? ""}
        />
      ) : null}

      {shownTab === "risultati" ? (
        <MatchdayResults hub={hub} arrival={arrival} onArrived={() => setArrival(null)} onCup={() => go("coppa")} preview={preview} />
      ) : null}

      {shownTab === "classifica" && isDirectCup(hub.league.rules) ? (
        <>
          <p className="small muted">Questa lega è a eliminazione diretta: non c&apos;è una classifica, conta il tabellone.</p>
          <CupBracket leagueId={hub.league.id} live={cupLive(hub)} />
        </>
      ) : null}

      {shownTab === "classifica" && !isDirectCup(hub.league.rules) ? (
        <Classifica
          board={board}
          setBoard={setBoard}
          query={boardQuery}
          setQuery={setBoardQuery}
          roundLive={roundLive}
          liveReady={hub.liveReady}
          standings={hub.standings}
          liveRows={hub.liveStandings}
          mineId={mineId}
          waiting={hub.home.lastRoundNumber == null && hub.standings.every((row) => row.played === 0 && row.points === 0)}
          firstRound={firstCountedMatchday(hub.league.startMatchday, hub.league.rules)}
          pendingStart={awaitsStart(hub.league.rules)}
          onLeague={() => go("home")}
          onLineup={() => setTab("formazione")}
          cup={cupCut(hub)}
          onCup={() => go("coppa")}
        />
      ) : null}

      {shownTab === "coppa" ? (
        <CupBracket leagueId={hub.league.id} live={cupLive(hub)} />
      ) : null}

      {shownTab === "regolamento" ? <RegulationPanel leagueId={hub.league.id} /> : null}

      {shownTab === "lega" ? <LeagueSettingsTab hub={hub} pending={pending} admin={admin} /> : null}
      <LineupModals editor={lineup} canEdit={canEdit} pending={pending} weekForm={weekForm} />
    </div>
  );
}
