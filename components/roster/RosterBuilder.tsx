"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearInviteCookie, joinHref, readInviteCookie } from "@/lib/invite";
import { pushToast } from "@/lib/toast";
import { VisitorCard } from "@/components/VisitorCard";
import { BusyLabel } from "@/components/BusyLabel";
import { JoinImportPrompt } from "@/components/leagues/JoinImportPrompt";
import { TeamBadge } from "@/components/TeamBadge";
import { EmptyState } from "@/components/EmptyState";
import { ClubGrid } from "@/components/roster/ClubGrid";
import { ClubModal } from "@/components/roster/ClubModal";
import { RoleBar, rosterTodo } from "@/components/roster/RoleBar";
import { PlayerFormLine } from "@/components/players/PlayerFormLine";
import { usePlayerForm } from "@/components/players/usePlayerForm";
import { useTapGuard } from "@/components/useTapGuard";
import { evaluateRoster } from "@/lib/constraints";
import { DEFAULT_TEAM_NAME, hasOwnTeamName, TEAM_NAME_MAX } from "@/lib/team-name";
import { forgetHub } from "@/lib/hub-memory";
import { DEFAULT_RULES, ROLE_LABEL, ROLE_LETTER, type CatalogPlayer, type CatalogResponse, type CheckpointHistory, type PlayerRole, type RosterImportSource, type RosterMarket, type RosterState } from "@/lib/types";
import { readableError } from "@/lib/feedback";
import { CheckpointHistoryCard } from "@/components/leagues/CheckpointHistoryCard";
import { AvailabilityBadge } from "@/components/lineups/AvailabilityBadge";

const ROLE_ORDER: Record<PlayerRole, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

function roleMax(role: PlayerRole, rules: { gkMax: number; outfieldMax: number }) {
  return role === "GK" ? rules.gkMax : rules.outfieldMax;
}

/** Si legge solo quando si apre il Checkpoint. */
function MyCheckpoints({ leagueId }: { leagueId: string }) {
  const [data, setData] = useState<{ history: CheckpointHistory; hasTeam: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/leagues/${leagueId}/checkpoints`)
      .then(async (response) => {
        const body = await response.json() as { history?: CheckpointHistory; hasTeam?: boolean; error?: string };
        if (!response.ok || !body.history) throw new Error(body.error ?? "Storico non disponibile.");
        if (!cancelled) setData({ history: body.history, hasTeam: Boolean(body.hasTeam) });
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(readableError(reason, "Storico non disponibile."));
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId]);
  if (error) return <p className="banner">{error}</p>;
  if (!data) return <div className="skeleton skeleton-card" role="status" aria-label="Carico lo storico" />;
  return <CheckpointHistoryCard history={data.history} hasTeam={data.hasTeam} />;
}

export function RosterBuilder({
  signedIn,
  catalog,
  initialRoster,
  loadError,
  checkpointNote = null,
  leagueId = null,
  leagueName = "",
  startEditing = false,
}: {
  signedIn: boolean;
  catalog: CatalogResponse | null;
  initialRoster: RosterState | null;
  loadError: string | null;
  checkpointNote?: string | null;
  leagueId?: string | null;
  leagueName?: string;
  /** Si arriva da «Crea la tua rosa»: si apre subito la scelta dei calciatori. */
  startEditing?: boolean;
}) {
  const rules = catalog?.rules ?? DEFAULT_RULES;
  const players = catalog?.players ?? [];
  const clubs = catalog?.clubs ?? [];
  const knownIds = new Set(players.map((player) => player.id));
  const [query, setQuery] = useState("");
  const [roleFocus, setRoleFocus] = useState<PlayerRole | null>(null);
  const [openClubId, setOpenClubId] = useState<string | null>(null);
  /** Alla prima rosa il nome di partenza non si propone: lo sceglie chi gioca. */
  const [teamName, setTeamName] = useState(() => {
    const saved = initialRoster?.teamName ?? "";
    if (hasOwnTeamName(saved)) return saved;
    return initialRoster && initialRoster.playerIds.length === 0 ? "" : saved || DEFAULT_TEAM_NAME;
  });
  const nameInput = useRef<HTMLInputElement>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(
    (initialRoster?.playerIds ?? []).filter((id) => knownIds.has(id)),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(loadError);
  const [pending, setPending] = useState(false);
  const [joinOffer, setJoinOffer] = useState<{ targetName: string; sources: RosterImportSource[] } | null>(null);
  const flight = useRef(false);
  const picks = useTapGuard();
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  /** «edit» è la scelta dei calciatori, che si apre dal Checkpoint. */
  /** Chi non ha ancora una rosa la compone: non è un cambio e non passa dal Checkpoint. */
  const [firstRoster, setFirstRoster] = useState(Boolean(initialRoster) && (initialRoster?.playerIds.length ?? 0) === 0);
  const [mode, setMode] = useState<"rosa" | "checkpoint" | "edit">(startEditing || firstRoster ? "edit" : "rosa");
  const [justSaved, setJustSaved] = useState(false);
  const playerForm = usePlayerForm(signedIn);
  const [info, setInfo] = useState(false);
  const market: RosterMarket = initialRoster?.market ?? { locked: false, gameweekNumber: null, message: null };
  const [appliesFrom, setAppliesFrom] = useState(initialRoster?.appliesFrom ?? 1);
  const locked = market.locked;

  useEffect(() => {
    setInviteCode(readInviteCookie());
  }, []);

  const selected = useMemo(
    () => selectedIds
      .map((id) => players.find((player) => player.id === id))
      .filter((player): player is CatalogPlayer => Boolean(player)),
    [players, selectedIds],
  );
  const report = evaluateRoster(selected, clubs, rules);
  const nameMissing = teamName.trim().length < 2;
  const readyToSave = report.ready && !nameMissing;
  const needle = query.trim().toLocaleLowerCase("it");

  const clubCards = useMemo(() => {
    return clubs.flatMap((club) => {
      const squad = players.filter((player) => player.clubId === club.id);
      const chosen = selected.find((player) => player.clubId === club.id) ?? null;
      const clubMatches = !needle || `${club.name} ${club.shortName}`.toLocaleLowerCase("it").includes(needle);
      const matchNames = needle
        ? squad.filter((player) => player.fullName.toLocaleLowerCase("it").includes(needle)).map((player) => player.fullName)
        : [];
      const roleMatches = !roleFocus || squad.some((player) => player.role === roleFocus);
      if (!roleMatches || (!clubMatches && matchNames.length === 0)) return [];
      return [{ club, chosen, matchNames: clubMatches ? [] : matchNames }];
    });
  }, [clubs, players, selected, needle, roleFocus]);

  const openClub = clubs.find((club) => club.id === openClubId) ?? null;
  const openPlayers = openClub
    ? players
        .filter((player) => {
          if (player.clubId !== openClub.id) return false;
          const chosen = selected.some((item) => item.id === player.id);
          const matchesQuery = !needle || chosen || player.fullName.toLocaleLowerCase("it").includes(needle);
          const matchesRole = !roleFocus || chosen || player.role === roleFocus;
          return matchesQuery && matchesRole;
        })
        .sort((left, right) =>
          ROLE_ORDER[left.role] - ROLE_ORDER[right.role]
          || left.fullName.localeCompare(right.fullName, "it"),
        )
    : [];

  const closeClub = useCallback(() => setOpenClubId(null), []);

  function askName() {
    nameInput.current?.scrollIntoView({ block: "center" });
    nameInput.current?.focus({ preventScroll: true });
  }

  function removePlayer(playerId: string) {
    if (locked || pending) return;
    picks.occupy(playerId, () => {
      setMessage(null);
      setJustSaved(false);
      setSelectedIds((current) => current.filter((id) => id !== playerId));
    });
  }

  function resetRoster() {
    if (locked || pending || selectedIds.length === 0) return;
    picks.hold("reset", () => {
      const confirmed = window.confirm(
        "Svuotare tutta la rosa e ricominciare da zero? Il salvataggio resta chiuso finché ruoli e club non sono di nuovo validi.",
      );
      if (!confirmed) return;
      setSelectedIds([]);
      setOpenClubId(null);
      setMessage(null);
      setError(null);
    });
  }

  function togglePlayer(player: CatalogPlayer) {
    if (locked || pending) return;
    picks.occupy(player.id, () => {
      setMessage(null);
      setJustSaved(false);
      setSelectedIds((current) => {
        if (current.includes(player.id)) return current.filter((id) => id !== player.id);
        const currentPlayers = current
          .map((id) => players.find((item) => item.id === id))
          .filter((item): item is CatalogPlayer => Boolean(item));
        const clubTaken = currentPlayers.some((item) => item.clubId === player.clubId);
        const roleCount = currentPlayers.filter((item) => item.role === player.role).length;
        if (clubTaken || roleCount >= roleMax(player.role, rules)) return current;
        return [...current, player.id];
      });
      setOpenClubId(null);
    });
  }

  async function save() {
    if (flight.current || picks.locked || locked || !readyToSave) return;
    flight.current = true;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/roster", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamName, playerIds: selected.map((player) => player.id), leagueId }),
      });
      const body = (await response.json()) as { error?: string; roster?: { appliesFrom?: number } };
      if (!response.ok) {
        const text = body.error ?? "Salvataggio rifiutato.";
        setError(text);
        pushToast("err", text);
        return;
      }
      if (body.roster?.appliesFrom) setAppliesFrom(body.roster.appliesFrom);
      // La pagina di lega tenuta in memoria ha ancora la rosa di prima.
      if (leagueId) forgetHub(leagueId);
      const invite = readInviteCookie();
      if (invite) {
        const join = await fetch("/api/leagues/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: invite }),
        });
        const joined = (await join.json()) as {
          error?: string;
          league?: { id: string };
          needsImport?: boolean;
          targetName?: string;
          sources?: RosterImportSource[];
        };
        if (joined.needsImport && joined.targetName && joined.sources) {
          setJoinOffer({ targetName: joined.targetName, sources: joined.sources });
          pushToast("ok", "Rosa salvata. Scegli se portarla nella lega nuova.");
          return;
        }
        if (join.ok && joined.league?.id) {
          clearInviteCookie();
          pushToast("ok", "Rosa salvata. Ti sto iscrivendo alla lega.");
          window.location.assign(`/leghe/${joined.league.id}`);
          return;
        }
        const text = joined.error ?? "Rosa salvata, ma l'iscrizione alla lega non è riuscita.";
        setError(text);
        pushToast("err", text);
        return;
      }
      const from = `Vale dalla giornata ${body.roster?.appliesFrom ?? appliesFrom}.`;
      setMessage(from);
      setJustSaved(true);
      setFirstRoster(false);
      pushToast("ok", `Rosa salvata. ${from}`);
      window.scrollTo(0, 0);
    } catch (reason) {
      const text = readableError(reason, "Salvataggio non riuscito.");
      setError(text);
      pushToast("err", text);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  async function finishInvite(importFromLeagueId: string | null) {
    const invite = readInviteCookie();
    if (!invite || flight.current) return;
    flight.current = true;
    setPending(true);
    setError(null);
    try {
      const join = await fetch("/api/leagues/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: invite, confirmed: true, importFromLeagueId }),
      });
      const joined = (await join.json()) as { error?: string; league?: { id: string } };
      if (!join.ok || !joined.league?.id) {
        const text = joined.error ?? "Iscrizione non riuscita.";
        setError(text);
        pushToast("err", text);
        return;
      }
      clearInviteCookie();
      window.location.assign(`/leghe/${joined.league.id}`);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  if (!signedIn) {
    return (
      <VisitorCard
        heading="h1"
        title="Entra per costruire la rosa"
        text="Venti calciatori, uno per ogni club di Serie A. Nessun credito e nessuna asta."
        next={inviteCode ? joinHref(inviteCode) : null}
      />
    );
  }

  if (joinOffer) {
    return (
      <div className="stack">
        {error ? <p className="banner">{error}</p> : null}
        <JoinImportPrompt
          targetName={joinOffer.targetName}
          sources={joinOffer.sources}
          pending={pending}
          onPick={(importFromLeagueId) => void finishInvite(importFromLeagueId)}
        />
      </div>
    );
  }

  const head = (
    <header className="rosa-head">
      <div>
        <h1 className="section-title">Squadra</h1>
        <p className="small muted">{[teamName, leagueName, `${selected.length}/${rules.squadSize}`].filter(Boolean).join(" · ")}</p>
      </div>
      <button className="info-button" type="button" aria-expanded={info} aria-label="Come funziona la rosa" onClick={() => setInfo((current) => !current)}>i</button>
    </header>
  );
  const infoCard = info ? (
    <p className="card rosa-info">
      Apri un club e scegli un calciatore: la lista si chiude da sola. Togli sta a destra sulla tessera del club.
      Durante le partite della giornata la rosa resta ferma. Al salvataggio restano un club ciascuno e i limiti di ruolo.
      Questa rosa vale solo in questa lega.
      I cambi valgono dalla giornata {appliesFrom}.
    </p>
  ) : null;

  const sections = (
    <div className="hub-seg" role="group" aria-label="Cosa vedere">
      <button type="button" aria-pressed={mode === "rosa"} onClick={() => setMode("rosa")}>Rosa</button>
      <button type="button" aria-pressed={mode === "checkpoint"} onClick={() => setMode("checkpoint")}>Checkpoint</button>
    </div>
  );

  if (mode === "checkpoint") {
    return (
      <div className="stack">
        {head}
        {infoCard}
        {sections}
        <section className="card stack">
          <p className="small muted">{market.message ?? checkpointNote ?? `I cambi valgono dalla giornata ${appliesFrom}.`}</p>
          <button className="primary" type="button" onClick={() => setMode("edit")}>{locked ? "Guarda la scelta per club" : "Cambia la rosa"}</button>
        </section>
        {leagueId ? <MyCheckpoints leagueId={leagueId} /> : null}
      </div>
    );
  }

  if (mode === "rosa") {
    return (
      <div className="stack">
        {head}
        {infoCard}
        {sections}
        {error ? <p className="banner">{error}</p> : null}
        {market.message ? <p className="small muted">{market.message}</p> : null}
        {selected.length === 0 ? (
          <EmptyState title="Rosa ancora vuota" action={<button className="primary" type="button" onClick={() => setMode("edit")}>Componi la rosa</button>}>
            Si sceglie un calciatore per club, poi si salva.
          </EmptyState>
        ) : (["GK", "DEF", "MID", "FWD"] as PlayerRole[]).map((role) => {
          const rows = selected.filter((player) => player.role === role).sort((left, right) => left.fullName.localeCompare(right.fullName, "it"));
          if (rows.length === 0) return null;
          return (
            <section className="rosa-role rosa-role-card" key={role}>
              <h2><span className="role-chip" data-role={role} aria-hidden="true">{ROLE_LETTER[role]}</span>{ROLE_LABEL[role]}<small>{rows.length}</small></h2>
              {rows.map((player) => (
                <div className="rosa-line" key={player.id}>
                  <TeamBadge teamName={player.clubShort} />
                  <div className="rosa-name">
                    <strong>{player.fullName}<AvailabilityBadge player={{ ...player, availability: playerForm?.availability[player.id] }} /></strong>
                    <PlayerFormLine player={player} form={playerForm} />
                  </div>
                  <span>{player.clubShort}</span>
                </div>
              ))}
            </section>
          );
        })}
      </div>
    );
  }

  const lineupHref = leagueId ? `/leghe/${leagueId}?tab=formazione` : "/leghe";

  return (
    <div className="stack">
      {head}
      {infoCard}
      {justSaved ? (
        <section className="card stack roster-done" role="status">
          <h2>Rosa salvata</h2>
          <p>{message} Ora schiera la formazione.</p>
          <Link className="primary" href={lineupHref}>Schiera la formazione</Link>
        </section>
      ) : null}
      {firstRoster ? (
        <p className="roster-intro">
          Scegli un calciatore per ogni club: {rules.squadSize} in tutto. Portieri da {rules.gkMin} a {rules.gkMax}, gli altri ruoli da {rules.outfieldMin} a {rules.outfieldMax}.
        </p>
      ) : null}
      <div className="row roster-toolbar">
        {firstRoster ? null : <button className="ghost" type="button" onClick={() => setMode("rosa")}>Torna alla rosa</button>}
        <label className="team-name-field">
          Nome squadra
          <input
            ref={nameInput}
            value={teamName}
            maxLength={TEAM_NAME_MAX}
            placeholder="Es. Atletico Divano"
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => {
              setTeamName(event.target.value);
              setJustSaved(false);
            }}
            disabled={pending}
          />
        </label>
      </div>
      {/* Finché manca qualcosa basta un contatore: la barra con «Salva rosa» compare quando serve. */}
      {justSaved ? null : readyToSave ? (
        <div className="thumb-bar lineup-bar roster-bar">
          <p className="roster-count" data-ok="true" role="status">
            <strong>{report.total}/{rules.squadSize}</strong>
            <span>{rosterTodo(report, rules)}</span>
          </p>
          <button className="primary" type="button" disabled={pending || picks.locked || locked || !catalog} aria-busy={pending} onClick={() => void save()}>
            <BusyLabel pending={pending} idle="Salva rosa" busy="Salvataggio..." />
          </button>
        </div>
      ) : (
        <div className="roster-pill" role="status">
          <strong>{report.total}/{rules.squadSize}</strong>
          {report.ready
            ? <button type="button" onClick={askName}>Dai un nome alla squadra</button>
            : <span>{rosterTodo(report, rules)}</span>}
        </div>
      )}
      {market.message ? <p className="banner">{market.message}</p> : firstRoster || justSaved ? null : (
        <p className="small muted">{checkpointNote ?? `I cambi valgono dalla giornata ${appliesFrom}.`}</p>
      )}
      {inviteCode ? <p className="banner ok">Hai un invito in sospeso. Salva la rosa e entri in lega senza digitare il codice.</p> : null}
      {error ? <p className="banner">{error}</p> : null}
      <section className="panel roster-main" data-pending={pending || picks.locked}>
        <div className="roster-main-head">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cerca un club o un calciatore"
            aria-label="Cerca un club o un calciatore"
          />
        </div>
        <RoleBar report={report} rules={rules} roleFocus={roleFocus} onRoleFocus={setRoleFocus} />
        <ClubGrid
          clubs={clubCards}
          locked={locked || pending}
          busyId={picks.busyId}
          onOpen={(clubId) => {
            if (locked || pending) return;
            picks.occupy(clubId, () => setOpenClubId(clubId));
          }}
          onRemove={removePlayer}
        />
      </section>
      {selectedIds.length > 0 ? (
        <button className="text-button roster-reset" type="button" disabled={pending || picks.locked || locked} aria-busy={picks.busyId === "reset"} onClick={resetRoster}>
          Ricomincia da zero
        </button>
      ) : null}
      {openClub ? (
        <ClubModal
          club={openClub}
          players={openPlayers}
          chosen={selected.find((player) => player.clubId === openClub.id) ?? null}
          roleCounts={report.roles}
          rules={rules}
          locked={locked || pending}
          busyId={picks.busyId}
          form={playerForm}
          onToggle={togglePlayer}
          onClose={closeClub}
        />
      ) : null}
    </div>
  );
}
