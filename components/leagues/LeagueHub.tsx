"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { EmptyState } from "@/components/EmptyState";
import { LeagueAdminPanel } from "@/components/leagues/LeagueAdminPanel";
import { LeagueRulesReadout } from "@/components/leagues/LeagueRulesReadout";
import { fetchOpponent } from "@/components/leagues/fetch-opponent";
import { fetchWeek } from "@/components/leagues/fetch-week";
import { useShown } from "@/components/ShowMore";
import { ScoringChoiceDialog } from "@/components/leagues/ScoringChoiceDialog";
import { LeagueBoard } from "@/components/leagues/LeagueBoard";
import { BackLink } from "@/components/leagues/BackLink";
import { LeagueLanding } from "@/components/leagues/LeagueLanding";
import { LeagueTeams } from "@/components/leagues/LeagueTeams";
import { MatchdayResults, type Arrival } from "@/components/leagues/MatchdayResults";
import { CupBracket } from "@/components/leagues/CupBracket";
import { cupSize } from "@/lib/cup";
import { cupWindow, isDirectCup } from "@/lib/league-rules";
import { MyPagelle } from "@/components/leagues/MyPagelle";
import { Pitch } from "@/components/leagues/Pitch";
import { TeamBadge } from "@/components/TeamBadge";
import { AvailabilityBadge, isUnavailable } from "@/components/lineups/AvailabilityBadge";
import { CompactLineup } from "@/components/lineups/CompactLineup";
import { compactFromLive, LIVE_NOTE } from "@/lib/lineups/compact-sheet";
import { WheelPicker } from "@/components/lineups/WheelPicker";
import { BenchOrder } from "@/components/lineups/BenchOrder";
import { DeadlineCountdown } from "@/components/home/DeadlineCountdown";
import { PlayerFormLine } from "@/components/players/PlayerFormLine";
import { usePlayerForm } from "@/components/players/usePlayerForm";
import { pickScore } from "@/lib/player-form";
import {
  FORMATIONS,
  autoLineup,
  countRoles,
  formationById,
  formationIssue,
  inferFormation,
  missingStarters,
  roleCap,
  suggestLineup,
  trimToFormation,
  type FormationId,
} from "@/lib/formations";
import { hubTabOf, isHubTab, LEAGUE_TAB_EVENT, type HubTab } from "@/lib/hub-tabs";
import { InfoTip } from "@/components/InfoTip";
import type { LeagueRules } from "@/lib/league-rules";
import type { ScoringApply } from "@/lib/scoring-history";
import type { CatalogPlayer, LeagueDetail, LeagueHubData, LiveLineupSheet, PlayerRole, SavedLineup, ScoringChoice } from "@/lib/types";
import { RegulationPanel } from "@/components/rules/RegulationView";
import { ROLE_LABEL } from "@/lib/types";
import { useTapGuard } from "@/components/useTapGuard";
import { pushToast } from "@/lib/toast";
import { triggerHaptic } from "@/lib/native/bridge";
import { readAction, readableError } from "@/lib/feedback";
import { awaitsStart } from "@/lib/league-rules";
import { entryNote, firstCountedMatchday, isLongBoard, resultsGameweek } from "@/lib/screen-notes";
import { rememberHub } from "@/lib/hub-memory";
import { formatNumber } from "@/lib/format-points";

const BENCH_ROLES: PlayerRole[] = ["GK", "DEF", "MID", "FWD"];
const ROLE_LETTER: Record<PlayerRole, string> = { GK: "P", DEF: "D", MID: "C", FWD: "A" };

async function readJson<T>(response: Response): Promise<T> {
  return readAction<T>(response);
}

/**
 * Chiusa la formazione vale solo quella salvata: proposte e modifiche in sospeso non contano.
 * Senza formazione salvata vale quella d'ufficio, la stessa che registrerà il calcolo.
 */
function savedPick(hub: LeagueHubData): LeagueHubData["lineup"] {
  return hub.lineupOrigin === "saved" || hub.lineupOrigin === "office"
    ? hub.lineup
    : { playerIds: [], benchIds: [], captainId: null, viceId: null };
}

/** «venerdì 4 dicembre alle ore 20:10», ora italiana. */
function closingTime(deadlineAt: string) {
  return new Intl.DateTimeFormat("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  }).format(new Date(deadlineAt));
}

function formatPoints(value: number | null) {
  if (value === null) return "—";
  return formatNumber(value);
}

/** Ciò che il pannello dell'admin manda a salvare. */
type LeagueAdminInput = {
  name: string;
  startMatchday: number;
  endMatchday: number;
  regenerateCode?: boolean;
  rules?: LeagueRules;
  scoringApply?: ScoringApply;
};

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
  const [playerIds, setPlayerIds] = useState(initial.lineup.playerIds);
  const [benchIds, setBenchIds] = useState(initial.lineup.benchIds);
  const [pickerRole, setPickerRole] = useState<PlayerRole | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [formationId, setFormationId] = useState<FormationId>(
    inferFormation(countRoles(initial.roster, initial.lineup.playerIds)).id,
  );
  const [captainId, setCaptainId] = useState(initial.lineup.captainId);
  const [viceId, setViceId] = useState(initial.lineup.viceId);
  const [armOpen, setArmOpen] = useState<"captain" | "vice" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [scoringAsk, setScoringAsk] = useState<{ input: LeagueAdminInput; choice: ScoringChoice } | null>(null);
  const [pending, setPending] = useState(false);
  const flight = useRef(false);
  /** Salvataggi formazione in fila: partono uno alla volta, vince l'ultimo. */
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const lastSent = useRef<string | null>(null);
  const [shownAsSaved, setShownAsSaved] = useState<string | null>(null);
  const picks = useTapGuard();
  const [now, setNow] = useState(() => Date.now());
  const [closedNote, setClosedNote] = useState<string | null>(null);
  /** La giornata che era modificabile e quella già mostrata come chiusa. */
  const editableWeek = useRef<string | null>(null);
  const closedWeek = useRef<string | null>(null);
  const latestHub = useRef(initial);
  latestHub.current = hub;
  const onScreen = useRef("");
  onScreen.current = JSON.stringify([playerIds, benchIds, captainId, viceId]);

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

  useEffect(() => {
    setHub(initial);
    if (!initial.editable) showPick(savedPick(initial), initial.roster);
  }, [initial]);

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
  /** Nelle finestre di scelta i migliori stanno in alto. */
  const byForm = (players: CatalogPlayer[]) => (weekForm
    ? [...players].sort((left, right) => pickScore(right, weekForm) - pickScore(left, weekForm))
    : players);

  // Panchina sempre completa: chi non è in campo entra in fondo alla panchina, poi si riordina trascinando.
  useEffect(() => {
    if (!canEdit) return;
    const missing = hub.roster
      .filter((player) => !playerIds.includes(player.id) && !benchIds.includes(player.id))
      .sort((left, right) => BENCH_ROLES.indexOf(left.role) - BENCH_ROLES.indexOf(right.role))
      .map((player) => player.id);
    if (missing.length > 0) setBenchIds((current) => [...current, ...missing.filter((id) => !current.includes(id))]);
  }, [canEdit, hub.roster, playerIds, benchIds]);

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

  // Quando la formazione si chiude si mostra quello che il server ha davvero.
  useEffect(() => {
    const week = hub.selectedGameweekId;
    if (canEdit) {
      editableWeek.current = week;
      return;
    }
    if (preview || !week || (!hub.editable && editableWeek.current !== week) || closedWeek.current === week) return;
    closedWeek.current = week;
    void showSavedLineup();
  }, [canEdit, hub.editable, hub.selectedGameweekId]);

  function showPick(pick: LeagueHubData["lineup"], roster: CatalogPlayer[]) {
    setPlayerIds(pick.playerIds);
    setBenchIds(pick.benchIds);
    setPickerRole(null);
    setReplacingId(null);
    setFormationId(inferFormation(countRoles(roster, pick.playerIds)).id);
    setCaptainId(pick.captainId);
    setViceId(pick.viceId);
  }

  function applyHub(nextHub: LeagueHubData) {
    setHub(nextHub);
    setClosedNote(null);
    showPick(nextHub.editable ? nextHub.lineup : savedPick(nextHub), nextHub.roster);
  }

  async function showSavedLineup() {
    const shown = onScreen.current;
    // Un invio partito prima della chiusura può ancora arrivare: si aspetta il suo esito.
    await saveQueue.current;
    let latest = latestHub.current;
    showPick(savedPick(latest), latest.roster);
    setMessage(null);
    try {
      const body = await readJson<{ hub: LeagueHubData }>(
        await fetch(`/api/leagues/${latest.league.id}/hub?gameweek=${latest.selectedGameweekId}`),
      );
      latest = body.hub;
      applyHub(latest);
    } catch {
      // Senza rete resta l'ultima formazione salvata già ricevuta.
    }
    const saved = savedPick(latest);
    showPick(saved, latest.roster);
    const same = shown === JSON.stringify([saved.playerIds, saved.benchIds, saved.captainId, saved.viceId]);
    setClosedNote(latest.lineupOrigin === "office"
      ? "Tempo scaduto: per questa giornata non risulta una formazione salvata. Vale quella d'ufficio."
      : latest.lineupOrigin !== "saved"
      ? "Tempo scaduto: per questa giornata non risulta una formazione salvata."
      : same
        ? "Tempo scaduto: questa è la formazione salvata."
        : "Tempo scaduto: le modifiche non salvate non valgono. Questa è la formazione salvata.");
  }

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

  function chooseFormation(nextId: FormationId) {
    if (!canEdit || pending) return;
    picks.hold(nextId, () => {
    const nextIds = trimToFormation(hub.roster, playerIds, formationById(nextId));
    setFormationId(nextId);
    setPlayerIds(nextIds);
    setBenchIds(benchIds.filter((id) => !nextIds.includes(id)));
    if (captainId && !nextIds.includes(captainId)) setCaptainId(null);
    if (viceId && !nextIds.includes(viceId)) setViceId(null);
    });
  }

  function place(player: CatalogPlayer) {
    if (!canEdit || pending || playerIds.includes(player.id)) return;
    picks.occupy(player.id, () => {
    const formation = formationById(formationId);
    const used = hub.roster.filter((item) => playerIds.includes(item.id) && item.role === player.role).length;
    if (used >= roleCap(formation, player.role) || playerIds.length >= 11) return;
    setPlayerIds([...playerIds, player.id]);
    setBenchIds(benchIds.filter((id) => id !== player.id));
    setPickerRole(null);
    setReplacingId(null);
    if (isUnavailable(player)) pushToast("err", "Attenzione: giocatore indisponibile per questo turno.");
    });
  }

  function replaceStarter(incoming: CatalogPlayer) {
    if (!canEdit || pending || !replacingId || incoming.id === replacingId) return;
    picks.occupy(incoming.id, () => {
    const outgoing = hub.roster.find((player) => player.id === replacingId);
    if (!outgoing || incoming.role !== outgoing.role || !playerIds.includes(replacingId)) return;
    setPlayerIds(playerIds.map((id) => (id === replacingId ? incoming.id : id)));
    // Scambio: chi esce prende in panchina il posto di chi entra.
    setBenchIds(benchIds.includes(incoming.id)
      ? benchIds.map((id) => (id === incoming.id ? outgoing.id : id))
      : benchIds);
    if (captainId === replacingId) setCaptainId(null);
    if (viceId === replacingId) setViceId(null);
    setReplacingId(null);
    if (isUnavailable(incoming)) pushToast("err", "Attenzione: giocatore indisponibile per questo turno.");
    });
  }

  function addToBench(player: CatalogPlayer) {
    if (!canEdit || pending || playerIds.includes(player.id) || benchIds.includes(player.id)) return;
    picks.occupy(player.id, () => {
      setBenchIds([...benchIds, player.id]);
      if (isUnavailable(player)) pushToast("err", "Attenzione: giocatore indisponibile per questo turno.");
    });
  }

  function moveBench(from: number, to: number) {
    if (!canEdit || pending || picks.locked) return;
    if (from === to || from < 0 || to < 0 || from >= benchIds.length || to >= benchIds.length) return;
    const next = [...benchIds];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setBenchIds(next);
  }

  function completeLineup() {
    if (!canEdit || pending) return;
    picks.hold("complete", () => {
      const byId = new Map(hub.roster.map((player) => [player.id, player]));
      const picked = suggestLineup(hub.roster, { playerIds, benchIds, captainId, viceId }, formationId, (id) => {
        const player = byId.get(id);
        return player ? pickScore(player, weekForm) : -1000;
      });
      if (!picked) {
        pushToast("err", "In rosa non c'è un modulo valido da schierare.");
        return;
      }
      setFormationId(picked.formationId);
      setPlayerIds(picked.playerIds);
      setBenchIds(picked.benchIds);
      setCaptainId(picked.captainId);
      setViceId(picked.viceId);
      setPickerRole(null);
      setReplacingId(null);
      setError(null);
      setMessage(null);
      pushToast("ok", "Formazione pronta: controllala e premi «Salva formazione».");
    });
  }

  function clearPitch() {
    if (!canEdit || pending) return;
    picks.hold("clear", () => {
    setPlayerIds([]);
    setBenchIds([]);
    setCaptainId(null);
    setViceId(null);
    setPickerRole(null);
    setReplacingId(null);
    setError(null);
    setMessage("Campo svuotato. L'ultima formazione salvata resta: la ritrovi in «Squadre» e riapre la giornata successiva.");
    });
  }

  function mark(playerId: string, kind: "captain" | "vice") {
    if (!canEdit || pending || !playerIds.includes(playerId)) return;
    picks.hold(`${kind}:${playerId}`, () => {
    if (kind === "captain") {
      setCaptainId(playerId);
      if (viceId === playerId) setViceId(null);
      return;
    }
    if (playerId === captainId) return;
    setViceId(playerId);
    });
  }

  async function fileTestLineup() {
    if (!selected || !canEdit || !allowTestFill || flight.current || pending) return;
    const picked = autoLineup(hub.roster);
    if (!picked) {
      pushToast("err", "In rosa non c'è un modulo valido da schierare.");
      return;
    }
    const issue = formationIssue(hub.roster, picked.playerIds);
    if (issue) {
      pushToast("err", issue);
      return;
    }
    setFormationId(picked.formationId);
    setPlayerIds(picked.playerIds);
    setBenchIds(picked.benchIds);
    setCaptainId(picked.captainId);
    setViceId(picked.viceId);
    setPickerRole(null);
    setReplacingId(null);
    flight.current = true;
    setPending(true);
    setError(null);
    setMessage(null);
    // Questa formazione sostituisce quelle ancora in coda: non partono più.
    lastSent.current = null;
    try {
      // Si mette in fila dopo gli invii già partiti, mai in parallelo.
      const sending = saveQueue.current.then(async () => readJson<{ saved: SavedLineup }>(
        await fetch(`/api/leagues/${hub.league.id}/lineup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            gameweekId: selected.id,
            playerIds: picked.playerIds,
            benchIds: picked.benchIds,
            captainId: picked.captainId,
            viceId: picked.viceId,
          }),
        }),
      ));
      saveQueue.current = sending.then(() => undefined, () => undefined);
      const body = await sending;
      markSaved(selected.id, body.saved);
      void refreshAfterSave(selected.id);
      setMessage("Formazione di test schierata e salvata.");
      pushToast("ok", "Formazione di test schierata e salvata.");
    } catch (reason) {
      const text = readableError(reason, "Schieramento di test non riuscito.");
      setError(text);
      pushToast("err", text);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  function saveLineup() {
    if (flight.current || pending) return;
    if (!selected || !canEdit) return;
    if (saveBlocked) {
      pushToast("err", `Non posso salvare perché ${saveReason}.`);
      return;
    }
    if (shapeIssue) {
      pushToast("err", shapeIssue);
      return;
    }
    const gameweekId = selected.id;
    const number = selected.number;
    const body = lineupBody;
    // La conferma compare subito; se il server rifiuta, arriva un avviso rosso.
    setError(null);
    setMessage(null);
    setShownAsSaved(body);
    pushToast("ok", `Formazione salvata per la giornata ${number}.`);
    void triggerHaptic();
    if (lastSent.current === body) return;
    lastSent.current = body;
    saveQueue.current = saveQueue.current.then(async () => {
      // Un invio alla volta: se nel frattempo è stata chiesta una formazione più recente,
      // questa non parte nemmeno (conta solo l'ultima).
      if (lastSent.current !== body) return;
      try {
        const result = await readJson<{ saved: SavedLineup }>(await fetch(`/api/leagues/${hub.league.id}/lineup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          // L'invio arriva in fondo anche se si chiude o si cambia pagina.
          keepalive: true,
        }));
        markSaved(gameweekId, result.saved);
        if (lastSent.current !== body) return;
        lastSent.current = null;
        setError(null);
        void refreshAfterSave(gameweekId);
      } catch (reason) {
        // Se è già in coda un salvataggio più recente, conta l'esito di quello.
        if (lastSent.current !== body) return;
        lastSent.current = null;
        setShownAsSaved((current) => (current === body ? null : current));
        const detail = readableError(reason, "Riprova da questa schermata.");
        const text = `Formazione della giornata ${number} NON salvata. ${detail}`;
        setError(text);
        pushToast("err", text);
        if (/bloccata/i.test(detail) && closedWeek.current !== gameweekId) {
          closedWeek.current = gameweekId;
          // Senza attendere qui: la lettura aspetta la fine di questa coda.
          void showSavedLineup();
        }
      }
    });
  }

  /** Segna la formazione come salvata senza cambiare ciò che è sullo schermo. */
  function markSaved(gameweekId: string, saved: SavedLineup) {
    setHub((current) => current.selectedGameweekId !== gameweekId ? current : {
      ...current,
      lineup: saved.lineup,
      lineupOrigin: "saved",
      carriedFromMatchday: null,
      home: { ...current.home, lineupSaved: true, lineupSavedAt: saved.savedAt ?? current.home.lineupSavedAt },
    });
  }

  /** Dopo il salvataggio rilegge in sottofondo il resto della lega, senza toccare la formazione sullo schermo. */
  async function refreshAfterSave(gameweekId: string) {
    try {
      const body = await readJson<{ hub: LeagueHubData }>(
        await fetch(`/api/leagues/${hub.league.id}/hub?gameweek=${gameweekId}`),
      );
      setHub((current) => (current.selectedGameweekId === body.hub.selectedGameweekId ? body.hub : current));
    } catch {
      // La formazione è già salvata e mostrata: se questa lettura non riesce, si aggiorna alla prossima apertura.
    }
  }

  /** Rilegge la lega dopo una modifica fatta fuori dalle impostazioni. */
  async function reloadHub() {
    const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${hub.league.id}/hub`));
    applyHub(body.hub);
  }

  async function saveLeagueAdmin(input: LeagueAdminInput) {
    if (flight.current) return;
    flight.current = true;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await readJson<{ league?: LeagueDetail; needsScoringChoice?: ScoringChoice }>(await fetch(`/api/leagues/${hub.league.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }));
      // Non ha salvato niente: prima l'admin dice da quando valgono i bonus cambiati.
      if (saved.needsScoringChoice) {
        setScoringAsk({ input, choice: saved.needsScoringChoice });
        return;
      }
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${hub.league.id}/hub`));
      applyHub(body.hub);
      const done = input.regenerateCode
        ? "Nuovo codice invito generato."
        : input.scoringApply === "from-now"
          ? "Impostazioni salvate. I bonus cambiati valgono da ora."
          : input.scoringApply === "all"
            ? "Impostazioni salvate. Tutte le giornate sono ricalcolate."
            : "Impostazioni della lega salvate.";
      setScoringAsk(null);
      setMessage(done);
      pushToast("ok", done);
    } catch (reason) {
      setScoringAsk(null);
      const text = readableError(reason, "Salvataggio non riuscito.");
      setError(text);
      pushToast("err", text);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  async function grantDelegate(userId: string) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await readJson(await fetch(`/api/leagues/${hub.league.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grantDelegateUserId: userId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${hub.league.id}/hub`));
      applyHub(body.hub);
      setMessage("Admin delegato nominato. Il laboratorio globale resta del super admin.");
    } catch (reason) {
      setError(readableError(reason, "Nomina non riuscita."));
    } finally {
      setPending(false);
    }
  }

  async function revokeDelegate(userId: string) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await readJson(await fetch(`/api/leagues/${hub.league.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revokeDelegateUserId: userId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${hub.league.id}/hub`));
      applyHub(body.hub);
      setMessage("Admin delegato rimosso.");
    } catch (reason) {
      setError(readableError(reason, "Revoca non riuscita."));
    } finally {
      setPending(false);
    }
  }

  async function transferOwner(userId: string) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await readJson(await fetch(`/api/leagues/${hub.league.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transferOwnerUserId: userId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${hub.league.id}/hub`));
      applyHub(body.hub);
      setMessage("Presidenza trasferita. Ora sei un partecipante della lega.");
    } catch (reason) {
      setError(readableError(reason, "Trasferimento non riuscito."));
    } finally {
      setPending(false);
    }
  }

  async function dissolve(confirmName: string) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await readJson(await fetch(`/api/leagues/${hub.league.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmName }),
      }));
      window.location.assign("/leghe");
    } catch (reason) {
      setError(readableError(reason, "Scioglimento non riuscito."));
      setPending(false);
    }
  }

  async function remove(fantasyTeamId: string) {
    setPending(true);
    setError(null);
    try {
      await readJson(await fetch(`/api/leagues/${hub.league.id}/members`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fantasyTeamId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${hub.league.id}/hub`));
      applyHub(body.hub);
    } catch (reason) {
      setError(readableError(reason, "Rimozione non riuscita."));
    } finally {
      setPending(false);
    }
  }

  const shapeIssue = formationIssue(hub.roster, playerIds);
  const hasCaptain = Boolean(captainId && playerIds.includes(captainId));
  const hasVice = Boolean(viceId && viceId !== captainId && playerIds.includes(viceId));
  const missingCaptainOrVice = !hasCaptain || !hasVice;
  const formation = formationById(formationId);
  const bench = benchIds
    .map((id) => hub.roster.find((player) => player.id === id))
    .filter((player): player is CatalogPlayer => Boolean(player));
  const fielded = playerIds
    .map((id) => hub.roster.find((player) => player.id === id))
    .filter((player): player is CatalogPlayer => Boolean(player));
  const available = hub.roster.filter((player) => !playerIds.includes(player.id) && !benchIds.includes(player.id));
  const missingBench = available.length > 0;
  /** Ciò che si invierebbe premendo «Salva»: serve anche a sapere se sullo schermo è cambiato qualcosa. */
  const lineupBody = JSON.stringify({ gameweekId: selected?.id ?? null, playerIds, benchIds, captainId, viceId });
  /** Sullo schermo c'è esattamente la formazione registrata per questa giornata? */
  const matchesSaved = shownAsSaved === lineupBody || (
    hub.lineupOrigin === "saved"
    && JSON.stringify([hub.lineup.playerIds, hub.lineup.benchIds, hub.lineup.captainId, hub.lineup.viceId])
      === JSON.stringify([playerIds, benchIds, captainId, viceId])
  );
  const unsavedNote = !canEdit || !selected || matchesSaved || hub.roster.length === 0
    ? null
    : hub.lineupOrigin === "saved"
      ? `Giornata ${selected.number}: modifiche non ancora salvate. Premi «Salva formazione» per confermarle.`
      : hub.lineupOrigin === "previous" && hub.carriedFromMatchday
        ? `Formazione proposta per la giornata ${selected.number}, presa dalla giornata ${hub.carriedFromMatchday}: non ancora salvata. Premi «Salva formazione» per confermarla.`
        : `Giornata ${selected.number}: formazione non ancora salvata.`;
  const saveProblems = [
    missingStarters(fielded.length),
    missingCaptainOrVice ? "manca capitano o vice" : null,
    missingBench ? "manca la panchina" : null,
  ].filter((problem): problem is string => Boolean(problem));
  const saveBlocked = saveProblems.length > 0;
  /** «a», «a e b», «a, b e c». */
  const saveReason = saveProblems.join(", ").replace(/, ([^,]*)$/, " e $1");
  const pickerPlayers = pickerRole
    ? byForm(hub.roster.filter((player) => player.role === pickerRole && !playerIds.includes(player.id)))
    : [];
  const replacing = hub.roster.find((player) => player.id === replacingId) ?? null;
  const replacementPlayers = replacing
    ? byForm(hub.roster.filter((player) => player.role === replacing.role && !playerIds.includes(player.id)))
    : [];

  return (
    <div className="stack">
      {shownTab === "risultati" ? (
        <header>
          <h1 className="section-title">Risultati</h1>
        </header>
      ) : shownTab === "classifica" ? (
        <header>
          <h1 className="section-title">Classifica</h1>
        </header>
      ) : shownTab === "formazione" ? (
        <header className="lineup-head">
          <h1 className="section-title">Formazione</h1>
          {selected ? (
            <div className="lineup-head-row">
              <p className="small muted" suppressHydrationWarning>
                Giornata {selected.number}{canEdit ? ` · chiude ${closingTime(selected.deadlineAt)}` : ""}
              </p>
              {canEdit ? <DeadlineCountdown deadlineAt={selected.deadlineAt} label="" compact /> : null}
            </div>
          ) : null}
        </header>
      ) : shownTab === "coppa" ? (
        <header>
          <BackLink label={hub.league.name} onClick={() => go("home")} />
          <h1 className="section-title">Coppa</h1>
        </header>
      ) : shownTab === "regolamento" ? (
        <header>
          <BackLink label={hub.league.name} onClick={() => go("home")} />
          <h1 className="section-title">Regolamento</h1>
        </header>
      ) : shownTab === "bacheca" ? (
        <header>
          <BackLink label={hub.league.name} onClick={() => go("home")} />
          <h1 className="section-title">Bacheca</h1>
        </header>
      ) : shownTab === "lega" ? (
        <header>
          <BackLink label={hub.league.name} onClick={() => go("home")} />
          <h1 className="section-title">Impostazioni lega</h1>
        </header>
      ) : null}
      {hostMode && hub.league.platformOverride ? (
        <p className="banner">Super admin <InfoTip label="Vista super admin">Puoi cambiare regole e admin di questa lega. Il Laboratorio resta la correzione dei tabellini di stagione.</InfoTip></p>
      ) : null}
      {error ? <p className="banner">{error}</p> : null}
      {message ? <p className="banner ok">{message}</p> : null}
      {shownTab === "bacheca" ? <LeagueBoard leagueId={hub.league.id} /> : null}
      {shownTab === "home" ? <LeagueLanding league={hub.league} needsRoster={mineId !== null && hub.roster.length === 0} onOpen={go} onChanged={reloadHub} /> : null}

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
        <section className="stack">
          {selected && selectedStarted ? (
            <p className="lock-badge">Formazione bloccata - Giornata in corso</p>
          ) : null}
          {closedNote ? <p className="banner" role="status">{closedNote}</p> : null}
          {unsavedNote && !(saveBlocked && fielded.length === 0) ? (
            <p className="lineup-status" role="status">
              {unsavedNote}
            </p>
          ) : null}
          {selected && !canEdit && !selectedStarted ? (
            <p className="banner">
              {hub.liveSheet
                ? `Giornata ${selected.number} in corso. Il fantavoto è voto + bonus + malus. I voti arrivano a partita finita.`
                : hub.home.phase === "live" || (hub.home.phase === "countdown" && !countdownOpen)
                  ? `Giornata ${hub.home.gameweekNumber ?? selected.number} in corso. La formazione si consulta. Il countdown della prossima parte a giornata finita.`
                  : hub.home.phase === "countdown" && next
                    ? `Questa giornata si consulta. La giornata ${next.number} è quella del countdown: lì si modifica la formazione.`
                    : "Questa giornata è chiusa. La formazione resta in consultazione."}
            </p>
          ) : null}

          {hub.lineupOrigin === "office" && !closedNote ? (
            <p className="banner" role="status">Non hai salvato la formazione: vale quella d'ufficio, cioè l'ultima salvata adattata alla rosa di questa giornata.</p>
          ) : null}
          {hub.liveSheet ? <PlayedLineup sheet={hub.liveSheet} /> : null}
          {hub.liveSheet ? null : (
            <section className="roster-main lineup-panel" data-pending={pending || picks.locked}>
              {canEdit && saveBlocked && hub.roster.length > 0 ? (
                <p className="lineup-todo">Per salvare: {saveReason}.</p>
              ) : null}
              {hub.roster.length === 0 ? (
                <EmptyState title="Prima crea la rosa" action={<Link className="primary" href="/rosa?componi=1">Crea la tua rosa</Link>}>
                  La formazione si sceglie tra i tuoi 20 calciatori, uno per club.
                </EmptyState>
              ) : (
                <div className="lineup-field">
                  {canEdit ? (
                    <div className="lineup-tools">
                      <label className="module-pick">
                        <span>Modulo</span>
                        <select
                          aria-label="Modulo"
                          value={formationId}
                          disabled={pending || picks.locked}
                          onChange={(event) => chooseFormation(event.target.value as FormationId)}
                        >
                          {FORMATIONS.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
                        </select>
                      </label>
                      <div className="lineup-quick">
                        {saveBlocked ? (
                          <button className="ghost" type="button" disabled={pending || picks.locked} aria-busy={picks.busyId === "complete"} onClick={completeLineup}>
                            {fielded.length === 0 ? "Schiera per me" : "Completa per me"}
                          </button>
                        ) : null}
                        {fielded.length > 0 ? (
                          <button
                            className="text-button"
                            type="button"
                            disabled={pending || picks.locked}
                            aria-busy={picks.busyId === "clear"}
                            onClick={clearPitch}
                          >
                            Svuota campo
                          </button>
                        ) : null}
                      </div>
                      <p className="small muted">Tocca un giocatore per cambiarlo</p>
                    </div>
                  ) : null}
                  <Pitch
                    formation={formation}
                    players={hub.roster}
                    playerIds={playerIds}
                    captainId={captainId}
                    viceId={viceId}
                    editable={canEdit && !pending && !picks.locked}
                    onReplace={setReplacingId}
                    onPickRole={setPickerRole}
                  />
                  {shapeIssue ? <p className="small">{shapeIssue}</p> : null}
                </div>
              )}
              {fielded.length > 0 ? (
                <div className="arm-box lineup-card">
                  <div className="lineup-card-head">
                    <h2>Capitano e vice</h2>
                  </div>
                  {([["captain", "Capitano", captainId], ["vice", "Vice", viceId]] as const).map(([kind, label, chosenId]) => {
                    const chosen = fielded.find((player) => player.id === chosenId) ?? null;
                    const blocked = !canEdit || pending || picks.locked || (kind === "vice" && fielded.length < 2);
                    return (
                      <button
                        key={kind}
                        className="arm-pick"
                        type="button"
                        disabled={blocked}
                        data-empty={!chosen}
                        onClick={() => setArmOpen(kind)}
                      >
                        <em className="arm-mark">{kind === "captain" ? "C" : "V"}</em>
                        <span className="arm-label">{label}</span>
                        <strong>{chosen ? chosen.fullName : canEdit ? "Scegli" : "Nessuno"}</strong>
                        {canEdit ? <span className="arm-chevron" aria-hidden="true">›</span> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {hub.roster.length === 0 ? null : <div className="lineup-card">
              <div className="lineup-card-head">
                <h2>Panchina</h2>
                <span>{bench.length}</span>
              </div>
              {canEdit && bench.length > 0 ? <p className="small muted">Entrano in quest'ordine. Trascina la maniglia ⋮⋮ per spostarli.</p> : null}
              {bench.length === 0 ? <p className="small">Nessuno in panchina.</p> : (
                <BenchOrder
                  players={bench}
                  editable={canEdit && !pending && !picks.locked}
                  onMove={moveBench}
                />
              )}
              {canEdit && available.length > 0 ? BENCH_ROLES.map((role) => {
                const players = available.filter((player) => player.role === role);
                if (players.length === 0) return null;
                return (
                  <div key={`avail-${role}`} className="bench-add">
                    <p className="bench-add-head"><span className="role-chip" data-role={role}>{ROLE_LETTER[role]}</span>Da aggiungere · {ROLE_LABEL[role]}</p>
                    <div className="side-list">
                      {players.map((player) => (
                        <button
                          className="side-row"
                          key={player.id}
                          type="button"
                          disabled={pending || picks.locked}
                          onClick={() => addToBench(player)}
                        >
                          <strong>{player.fullName}<AvailabilityBadge player={player} /></strong>
                          <span className="small muted"><TeamBadge teamName={player.clubShort} /> {player.clubShort}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }) : null}
              </div>}
            </section>
          )}
          {canEdit && !hub.liveSheet && hub.roster.length > 0 ? (
            <div className="thumb-bar lineup-bar">
              <span
                className="save-lineup"
                data-blocked={saveBlocked}
                onClick={() => {
                  if (!pending && saveBlocked) pushToast("err", `Non posso salvare perché ${saveReason}.`);
                }}
              >
                <button className="primary" type="button" disabled={pending || picks.locked || saveBlocked} aria-busy={pending} onClick={saveLineup}>
                  <BusyLabel pending={pending} idle={shownAsSaved === lineupBody ? "✓ Salvata" : "Salva formazione"} busy="Salvataggio..." />
                </button>
              </span>
              {allowTestFill ? (
                <button className="ghost" type="button" disabled={pending || picks.locked || hub.roster.length === 0} onClick={() => void fileTestLineup()}>
                  Schiera di test
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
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

      {shownTab === "lega" ? (
        hub.league.isManager ? (
          <LeagueAdminPanel
            key={`${hub.league.id}-${hub.league.joinCode}-${hub.league.rules.format}-${hub.league.delegates.map((delegate) => delegate.userId).join(",")}`}
            league={hub.league}
            pending={pending}
            onSave={saveLeagueAdmin}
            onRemove={remove}
            onGrant={grantDelegate}
            onRevoke={revokeDelegate}
            onTransfer={transferOwner}
            onDissolve={dissolve}
          />
        ) : <LeagueRulesReadout league={hub.league} />
      ) : null}
      {shownTab === "lega" && scoringAsk ? (
        <ScoringChoiceDialog
          choice={scoringAsk.choice}
          lastMatchday={scoringAsk.input.endMatchday}
          pending={pending}
          onPick={(scoringApply) => void saveLeagueAdmin({ ...scoringAsk.input, scoringApply })}
          onCancel={() => setScoringAsk(null)}
        />
      ) : null}
      {armOpen && canEdit ? (
        <WheelPicker
          title={armOpen === "captain" ? "Capitano" : "Vice"}
          items={[...fielded]
            .filter((player) => armOpen === "captain" || player.id !== captainId)
            .sort((left, right) => BENCH_ROLES.indexOf(left.role) - BENCH_ROLES.indexOf(right.role))
            .map((player) => ({ id: player.id, label: player.fullName, role: player.role, detail: player.clubShort }))}
          selectedId={armOpen === "captain" ? captainId : viceId}
          onClose={() => setArmOpen(null)}
          onConfirm={(playerId) => {
            mark(playerId, armOpen);
            setArmOpen(null);
          }}
        />
      ) : null}
      {replacing ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setReplacingId(null)}>
          <div className="modal" role="dialog" aria-label={`Sostituisci ${replacing.fullName}`} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>Sostituisci {replacing.fullName}</h2>
              <button className="ghost" type="button" onClick={() => setReplacingId(null)}>Chiudi</button>
            </div>
            <p className="small muted">
              {ROLE_LABEL[replacing.role]} non in campo. Chi entra e chi esce si scambiano di posto.
            </p>
            {replacementPlayers.length === 0 ? <p>Nessun calciatore libero in questo ruolo.</p> : (
              <div className="stack">
                {replacementPlayers.map((player) => (
                  <button
                    className="bench-player"
                    key={player.id}
                    type="button"
                    data-busy={picks.busyId === player.id}
                    disabled={pending || (picks.locked && picks.busyId !== player.id)}
                    aria-busy={picks.busyId === player.id}
                    onClick={() => replaceStarter(player)}
                  >
                    <strong>{player.fullName}<AvailabilityBadge player={player} /></strong>
                    <span>
                      {picks.busyId === player.id ? "Sostituisco..." : <><TeamBadge teamName={player.clubShort} /> {player.clubShort}</>}
                      {picks.busyId === player.id ? "" : benchIds.includes(player.id) ? " · in panchina" : ""}
                    </span>
                    <PlayerFormLine player={player} form={weekForm} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
      {pickerRole ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setPickerRole(null)}>
          <div className="modal" role="dialog" aria-label={ROLE_LABEL[pickerRole]} onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>{ROLE_LABEL[pickerRole]}</h2>
              <button className="ghost" type="button" onClick={() => setPickerRole(null)}>Chiudi</button>
            </div>
            <p className="small muted">Scegli chi schierare in questo posto del modulo.</p>
            {pickerPlayers.length === 0 ? <p>Nessun calciatore libero in questo ruolo.</p> : (
              <div className="stack">
                {pickerPlayers.map((player) => (
                  <button
                    className="bench-player"
                    key={player.id}
                    type="button"
                    data-busy={picks.busyId === player.id}
                    disabled={pending || (picks.locked && picks.busyId !== player.id)}
                    aria-busy={picks.busyId === player.id}
                    onClick={() => place(player)}
                  >
                    <strong>{player.fullName}<AvailabilityBadge player={player} /></strong>
                    <span>
                      {picks.busyId === player.id ? "Schiero..." : <><TeamBadge teamName={player.clubShort} /> {player.clubShort}</>}
                      {picks.busyId === player.id ? "" : benchIds.includes(player.id) ? " · in panchina" : ""}
                    </span>
                    <PlayerFormLine player={player} form={weekForm} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PlayedLineup({ sheet }: { sheet: LiveLineupSheet }) {
  return (
    <div className="stack">
      <section className="panel formation-card">
        <header className="live-head">
          <div>
            <h2>Giocatori in campo</h2>
            <p className="small muted">
              Proiezione in diretta
              <InfoTip label="Proiezione">{LIVE_NOTE} Anche difesa, bonus capitano e classifica ufficiale arrivano al calcolo.</InfoTip>
            </p>
          </div>
          <p className="live-total"><strong>{formatPoints(sheet.partialTotal)}</strong></p>
        </header>
        <CompactLineup {...compactFromLive(sheet)} />
      </section>
      {sheet.penalty != null ? (
        <p className="small">In questa lega chi non salva la formazione prende la penalità: {formatPoints(sheet.penalty)} punti.</p>
      ) : null}
    </div>
  );
}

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

/** I punti provvisori della giornata in corso, per il tabellone. */
function cupLive(hub: LeagueHubData) {
  if (hub.home.phase !== "live" || hub.home.gameweekNumber === null) return null;
  const points = new Map(hub.home.lastRound.flatMap((row) => (row.points == null ? [] : [[row.fantasyTeamId, row.points] as [string, number]])));
  return { matchday: hub.home.gameweekNumber, points };
}

/** Quante squadre della classifica vanno in coppa, per dirlo sotto la tabella. */
function cupCut(hub: LeagueHubData) {
  const window = cupWindow(hub.league.rules, { from: hub.league.startMatchday, to: hub.league.endMatchday });
  if (!window) return null;
  const size = hub.league.rules.cup.seeds.length
    || cupSize(hub.league.rules.cup.qualifiers, hub.league.participants.length, window.to - window.from + 1);
  return size >= 2 ? { size, from: window.from, to: window.to, seeds: hub.league.rules.cup.seeds } : null;
}

function Classifica({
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

