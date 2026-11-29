"use client";

import { useRef, useState } from "react";
import { ListImport, seasonName, type ImportOptions } from "@/components/admin/ListImport";
import { PlayerList } from "@/components/admin/PlayerList";
import { PlayerSheet } from "@/components/admin/PlayerSheet";
import { request } from "@/components/admin/save";
import { UnavailablePanel, type AvailabilityBoard } from "@/components/admin/UnavailablePanel";
import { PLAYER_TABS, type CurrentMark, type Listone, type ListPlayer, type ListRole, type PlayerTab } from "@/lib/admin-players";
import { readableError } from "@/lib/feedback";

export function PlayersDesk({ initialTab, options, initialSeasonId, initialListone, listError, initialBoard }: {
  initialTab: PlayerTab;
  options: ImportOptions | null;
  initialSeasonId: string;
  initialListone: Listone | null;
  listError: string | null;
  initialBoard: AvailabilityBoard | null;
}) {
  const [tab, setTab] = useState<PlayerTab>(initialTab);
  const [opened, setOpened] = useState<PlayerTab[]>([initialTab]);
  const [seasonId, setSeasonId] = useState(initialSeasonId);
  const [list, setList] = useState<{ data: Listone | null; error: string | null }>({ data: initialListone, error: listError });
  const [board, setBoard] = useState(initialBoard);
  const [picked, setPicked] = useState<string | null>(null);
  /** L'ultima stagione chiesta: una risposta più vecchia arrivata dopo non conta. */
  const wanted = useRef(initialSeasonId);

  function open(next: PlayerTab) {
    setTab(next);
    setOpened((current) => (current.includes(next) ? current : [...current, next]));
    window.history.replaceState(null, "", next === PLAYER_TABS[0].id ? window.location.pathname : `?scheda=${next}`);
  }

  async function loadList(id: string) {
    const season = options?.seasons.find((item) => item.id === id);
    const competition = options?.competitions.find((item) => item.id === season?.competitionId);
    if (!season || !competition) return;
    wanted.current = id;
    try {
      const data = await request<Listone>(`/api/admin/listone?competition=${encodeURIComponent(competition.code)}&season=${encodeURIComponent(season.code)}`);
      if (wanted.current === id) setList({ data, error: null });
    } catch (reason) {
      if (wanted.current === id) setList({ data: null, error: readableError(reason, "Listone non disponibile.") });
    }
  }

  function chooseSeason(id: string) {
    setSeasonId(id);
    setList({ data: null, error: null });
    void loadList(id);
  }

  const reloadBoard = async () => setBoard(await request<AvailabilityBoard>("/api/admin/availability"));

  const players = list.data?.players ?? [];
  const marks = new Map<string, CurrentMark>((board?.marks ?? []).map((mark) => [mark.playerId, mark]));
  const player = players.find((item) => item.id === picked) ?? null;
  // Gli stati riguardano la stagione in corso: guardandone un'altra non si segnano.
  const current = !options?.activeSeasonId || seasonId === options.activeSeasonId;

  function changeRole(changed: ListPlayer, role: ListRole) {
    setList((state) => (state.data ? {
      ...state,
      data: { ...state.data, players: state.data.players.map((item) => (item.id === changed.id ? { ...item, roleLabel: role, roleLocked: true } : item)) },
    } : state));
  }

  const waiting = list.error
    ? <p className="gd-message" data-tone="bad" role="alert">{list.error}</p>
    : <div className="sa-skeleton" role="status" aria-label="Caricamento" />;

  return (
    <div className="db gd adm">
      <div className="gd-tabs" role="tablist" aria-label="Sezioni dei calciatori">
        {PLAYER_TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => open(item.id)}>
            {item.label}{item.id === "indisponibili" && board && board.settings.unmatched.length > 0 ? ` · ${board.settings.unmatched.length}` : ""}
          </button>
        ))}
      </div>

      {opened.includes("elenco") ? (
        <div className="adm-panel" role="tabpanel" hidden={tab !== "elenco"}>
          {options && options.seasons.length > 1 ? (
            <label className="gd-select">
              <span>Stagione</span>
              <select value={seasonId} onChange={(event) => chooseSeason(event.target.value)}>
                {options.seasons.map((item) => <option key={item.id} value={item.id}>{seasonName(options, item.id)}</option>)}
              </select>
            </label>
          ) : null}
          {list.data ? <PlayerList key={seasonId} listone={list.data} marks={current ? marks : new Map()} onPick={(item) => setPicked(item.id)} /> : waiting}
        </div>
      ) : null}

      {opened.includes("indisponibili") ? (
        <div className="adm-panel" role="tabpanel" hidden={tab !== "indisponibili"}>
          {!board ? <p className="gd-message" data-tone="bad">Indisponibili non disponibili adesso. Ricarica tra poco.</p>
            : !list.data ? waiting
              : !current ? <p className="sa-muted">Torna alla stagione in corso nella scheda «Elenco».</p>
                : <UnavailablePanel board={board} players={players} reload={reloadBoard} onPick={(item) => setPicked(item.id)} />}
        </div>
      ) : null}

      {opened.includes("importa") ? (
        <div className="adm-panel" role="tabpanel" hidden={tab !== "importa"}>
          {options ? <ListImport options={options} initialSeasonId={seasonId} onImported={() => loadList(wanted.current)} /> : <p className="gd-message" data-tone="bad">Importazione non disponibile adesso. Ricarica tra poco.</p>}
        </div>
      ) : null}

      {player ? (
        <PlayerSheet
          key={`${player.id}-${marks.get(player.playerId)?.status ?? ""}`}
          player={player}
          mark={current ? marks.get(player.playerId) ?? null : null}
          matchday={current ? board?.matchday ?? null : null}
          onRole={changeRole}
          onMarked={reloadBoard}
          onClose={() => setPicked(null)}
        />
      ) : null}
    </div>
  );
}
