"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { BENCH_ROLES, readJson, savedPick } from "@/components/leagues/hub-helpers";
import { isUnavailable } from "@/components/lineups/AvailabilityBadge";
import { useTapGuard } from "@/components/useTapGuard";
import {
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
import { readableError } from "@/lib/feedback";
import { triggerHaptic } from "@/lib/native/bridge";
import { pickScore } from "@/lib/player-form";
import type { PlayerFormData } from "@/lib/player-form";
import { pushToast } from "@/lib/toast";
import type { CatalogPlayer, LeagueHubData, PlayerRole, SavedLineup } from "@/lib/types";

/**
 * Tutto ciò che serve a schierare la formazione: calciatori in campo e in panchina,
 * modulo, capitano e vice, salvataggio e conferme. Lo stato resta nella lega,
 * così passando da una scheda all'altra non si perde niente.
 */
export function useLineupEditor({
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
}: {
  initial: LeagueHubData;
  hub: LeagueHubData;
  setHub: Dispatch<SetStateAction<LeagueHubData>>;
  preview: boolean;
  canEdit: boolean;
  selected: LeagueHubData["gameweeks"][number] | null;
  weekForm: PlayerFormData | null;
  allowTestFill: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
  setError: (error: string | null) => void;
  setMessage: (message: string | null) => void;
  flight: { current: boolean };
}) {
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
  /** Salvataggi formazione in fila: partono uno alla volta, vince l'ultimo. */
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const lastSent = useRef<string | null>(null);
  const [shownAsSaved, setShownAsSaved] = useState<string | null>(null);
  const picks = useTapGuard();
  const [closedNote, setClosedNote] = useState<string | null>(null);
  /** La giornata che era modificabile e quella già mostrata come chiusa. */
  const editableWeek = useRef<string | null>(null);
  const closedWeek = useRef<string | null>(null);
  const latestHub = useRef(initial);
  latestHub.current = hub;
  const onScreen = useRef("");
  onScreen.current = JSON.stringify([playerIds, benchIds, captainId, viceId]);

  useEffect(() => {
    setHub(initial);
    if (!initial.editable) showPick(savedPick(initial), initial.roster);
  }, [initial]);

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

  return {
    playerIds,
    benchIds,
    pickerRole,
    setPickerRole,
    replacingId,
    setReplacingId,
    formationId,
    captainId,
    viceId,
    armOpen,
    setArmOpen,
    shownAsSaved,
    picks,
    closedNote,
    applyHub,
    chooseFormation,
    place,
    replaceStarter,
    addToBench,
    moveBench,
    completeLineup,
    clearPitch,
    mark,
    fileTestLineup,
    saveLineup,
    shapeIssue,
    formation,
    bench,
    fielded,
    available,
    lineupBody,
    unsavedNote,
    saveBlocked,
    saveReason,
    pickerPlayers,
    replacing,
    replacementPlayers,
  };
}

export type LineupEditor = ReturnType<typeof useLineupEditor>;
