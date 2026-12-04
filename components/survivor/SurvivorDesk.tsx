"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { adminSend, STATUS_LABEL } from "@/components/survivor/adminApi";
import { TeamBadge } from "@/components/TeamBadge";
import { pushToast } from "@/lib/toast";
import type { AdminView } from "@/lib/survivor/views";

type Player = AdminView["players"][number];
type PlayerPath = Player["paths"][number];
type Act = (body: Record<string, unknown>, done?: string, confirm?: string) => Promise<void>;

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

function unpaid(path: PlayerPath) {
  if (path.excluded) return false;
  // Il percorso regalo non ha quota: restano da pagare solo i suoi rientri.
  return (path.label !== "Percorso regalo" && !path.paid) || path.rebuys.some((rebuy) => !rebuy.paid);
}

const FILTERS = [
  { id: "all", label: "Tutti", match: () => true },
  { id: "unpaid", label: "Da pagare", match: (player: Player) => player.paths.some(unpaid) },
  { id: "alive", label: "In piedi", match: (player: Player) => player.paths.some((path) => path.alive && !path.excluded) },
  { id: "out", label: "Fuori", match: (player: Player) => player.paths.every((path) => !path.alive || path.excluded) },
  { id: "rebuy", label: "Possono rientrare", match: (player: Player) => player.paths.some((path) => path.canRebuy) },
  { id: "nopick", label: "Senza scelta", match: (player: Player) => player.paths.some((path) => path.options.length > 0 && !path.pickClubId) },
] as const;

export function SurvivorDesk({ initial }: { initial: AdminView }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [tab, setTab] = useState<"players" | "turn" | "settings">(initial.players.length === 0 ? "settings" : "players");
  const [busy, setBusy] = useState(false);
  const { tournament } = view;

  const act: Act = async (body, done, confirm) => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    try {
      const data = await adminSend({ id: tournament.id, ...body });
      if (data.detail) setView(data.detail);
      if (done) pushToast("ok", done);
      if (body.action === "delete") router.push("/admin/survivor");
    } catch (error) {
      pushToast("err", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const paths = view.players.flatMap((player) => player.paths);
  const tiles = [
    { label: "Giocatori", value: view.players.length },
    { label: "Percorsi in piedi", value: paths.filter((path) => path.alive && !path.excluded).length },
    { label: "Da pagare", value: paths.filter(unpaid).length },
  ];

  return (
    <div className="stack sv" aria-busy={busy}>
      <p className="sv-status">
        <i data-status={tournament.status}>{STATUS_LABEL[tournament.status]}</i>
        {tournament.isTest ? <i data-status="test">Prova</i> : null}
        <span>{view.turn ? `Turno ${view.turn.number}${view.turn.matchday ? ` · Giornata ${view.turn.matchday}` : ""}` : "Nessun turno"}</span>
      </p>

      {tournament.status === "draft" ? (
        <button type="button" className="primary sv-big" disabled={busy} onClick={() => void act({ action: "open" }, "Iscrizioni aperte", "Aprire le iscrizioni? Il torneo lo vedranno tutti.")}>
          Apri le iscrizioni
        </button>
      ) : null}

      <div className="sv-tiles">
        {tiles.map((tile) => <div key={tile.label}><strong>{tile.value}</strong><small>{tile.label}</small></div>)}
      </div>

      <div className="sv-seg" role="tablist">
        {([["players", "Giocatori"], ["turn", "Turno"], ["settings", "Impostazioni"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === "players" ? <Players view={view} busy={busy} act={act} /> : null}
      {tab === "turn" ? <TurnPanel view={view} busy={busy} act={act} /> : null}
      {tab === "settings" ? <Settings view={view} busy={busy} act={act} /> : null}
    </div>
  );
}

function Players({ view, busy, act }: { view: AdminView; busy: boolean; act: Act }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();
  const active = FILTERS.find((item) => item.id === filter)!;
  const shown = view.players.filter((player) =>
    active.match(player) && (!needle || `${player.name} ${player.email ?? ""}`.toLowerCase().includes(needle)));
  const names = new Map(view.clubs.map((club) => [club.id, club.name]));

  return (
    <>
      <input type="search" className="sv-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cerca per nome o email" aria-label="Cerca giocatore" />
      <div className="sv-chips">
        {FILTERS.map((item) => (
          <button key={item.id} type="button" className="chip" data-active={filter === item.id} onClick={() => setFilter(item.id)}>
            {item.label} {view.players.filter(item.match).length}
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className="muted">{view.players.length === 0 ? "Ancora nessun iscritto." : "Nessuno con questi filtri."}</p> : null}
      <ul className="user-list">
        {shown.map((player) => (
          <li key={player.id} data-open={open === player.id}>
            <button type="button" className="user-head" aria-expanded={open === player.id} onClick={() => setOpen(open === player.id ? null : player.id)}>
              <span className="user-name">
                <strong>{player.name}</strong>
                <span className="sv-dots">
                  {player.paths.map((path) => <i key={path.id} data-state={path.excluded ? "excluded" : path.alive ? "alive" : "out"} />)}
                </span>
                {player.paths.some(unpaid) ? <span className="user-tag">Da pagare</span> : null}
              </span>
              <span className="user-mail">{player.email ?? "Giocatore finto"}</span>
            </button>
            {open === player.id ? (
              <div className="user-panel">
                {player.paths.map((path) => (
                  <div key={path.id} className="sv-path">
                    <p>
                      <strong>{path.label}</strong>{" "}
                      <span className={path.alive && !path.excluded ? "sv-alive" : "sv-dead"}>
                        {path.excluded ? "escluso" : path.alive ? "in piedi" : `fuori al turno ${path.eliminatedTurn}`}
                      </span>
                    </p>

                    {path.label !== "Percorso regalo" ? (
                      <Paid label="Quota" paid={path.paid} disabled={busy} onToggle={() => void act({ action: "paid", pathId: path.id, paid: !path.paid }, path.paid ? "Segnato da pagare" : "Segnato pagato")} />
                    ) : null}
                    {path.rebuys.map((rebuy) => (
                      <Paid key={rebuy.id} label={`Rientro dal turno ${rebuy.eliminatedTurn}`} paid={rebuy.paid} disabled={busy} onToggle={() => void act({ action: "rebuyPaid", rebuyId: rebuy.id, paid: !rebuy.paid }, rebuy.paid ? "Segnato da pagare" : "Segnato pagato")} />
                    ))}

                    {path.options.length > 0 ? (
                      <label>
                        Squadra di questo turno
                        <select value={path.pickClubId ?? ""} disabled={busy} onChange={(event) => event.target.value && void act({ action: "pick", pathId: path.id, clubId: event.target.value }, "Scelta salvata")}>
                          <option value="">Non ha scelto</option>
                          {view.clubs.filter((club) => path.options.includes(club.id)).map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
                        </select>
                      </label>
                    ) : path.pickClubId ? <p>Scelta del turno: <strong>{names.get(path.pickClubId)}</strong></p> : null}

                    {path.history.length > 0 ? (
                      <ul className="sv-history">
                        {path.history.map((item) => <li key={item.turn} data-outcome={item.outcome}><small>T{item.turn}</small> {item.short}</li>)}
                      </ul>
                    ) : null}

                    <div className="user-actions">
                      {path.canRebuy ? (
                        <button type="button" className="primary" disabled={busy} onClick={() => void act({ action: "rebuy", pathId: path.id }, "Rientro registrato", `Far rientrare ${player.name} (${path.label})?`)}>
                          Fai rientrare
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={path.excluded ? "ghost" : "danger"}
                        disabled={busy}
                        onClick={() => void act({ action: "exclude", pathId: path.id, excluded: !path.excluded }, path.excluded ? "Riammesso" : "Escluso", path.excluded ? undefined : `Escludere ${player.name} (${path.label})? Potrai riammetterlo.`)}
                      >
                        {path.excluded ? "Riammetti" : "Escludi"}
                      </button>
                    </div>
                    {path.rebuyProblem && !path.excluded ? <p className="muted">Niente rientro: {path.rebuyProblem}</p> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function Paid({ label, paid, disabled, onToggle }: { label: string; paid: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="sv-paid" aria-pressed={paid} disabled={disabled} onClick={onToggle}>
      <span>{label}</span>
      <strong>{paid ? "Pagato" : "Non pagato"}</strong>
    </button>
  );
}

function TurnPanel({ view, busy, act }: { view: AdminView; busy: boolean; act: Act }) {
  const { tournament, turn } = view;
  const clubs = new Map(view.clubs.map((club) => [club.id, club]));
  const open = tournament.status === "open";
  const test = tournament.isTest;

  return (
    <>
      {view.verdict === "waiting_rebuys" ? <p className="banner ok">Resta un solo giocatore, ma qualcuno può ancora rientrare. Il vincitore arriva alla prossima chiusura.</p> : null}
      {view.verdict === "out_of_turns" && open ? (
        <button type="button" className="primary" disabled={busy} onClick={() => void act({ action: "declare" }, "Torneo concluso", "Dichiarare vincitori alla pari tutti i percorsi ancora in piedi?")}>
          Campionato finito: premia chi è in piedi
        </button>
      ) : null}

      {turn && test && open ? (
        <ol className="sv-steps">
          <li data-done={turn.closed}>
            <strong>1. Scelte</strong>
            <div className="user-actions">
              <button type="button" className="ghost" disabled={busy || turn.closed} onClick={() => void act({ action: "randomPicks", onlyFake: true }, "I finti hanno scelto")}>I finti scelgono</button>
              <button type="button" className="ghost" disabled={busy || turn.closed} onClick={() => void act({ action: "randomPicks" }, "Hanno scelto tutti")}>Scegli per tutti</button>
            </div>
          </li>
          <li data-done={turn.closed}>
            <strong>2. Chiusura</strong>
            <button type="button" className="ghost" disabled={busy || turn.closed} onClick={() => void act({ action: "closeTurn" }, "Scelte chiuse")}>{turn.closed ? "Chiuse" : "Chiudi le scelte"}</button>
          </li>
          <li>
            <strong>3. Risultati</strong>
            <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "randomResults" })}>Risultati a caso</button>
          </li>
          <li>
            <strong>4. Verdetto</strong>
            <button type="button" className="primary" disabled={busy || !turn.closed} onClick={() => void act({ action: "advance" }, "Turno calcolato")}>Calcola il turno</button>
          </li>
        </ol>
      ) : null}

      {turn && !test ? (
        <div className="card stack">
          <p>
            {turn.closed ? "Scelte chiuse. " : turn.deadlineAt ? `Le scelte si chiudono ${WHEN.format(turn.deadlineAt)}. ` : ""}
            Chiusura e verdetti sono automatici, con i risultati di FantaVenti. Rinvii e risultati si correggono in Giornata.
          </p>
          {open ? <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "advance" }, "Aggiornato")}>Aggiorna adesso</button> : null}
        </div>
      ) : null}

      {turn ? (
        <ul className="sv-matches">
          {turn.matches.map((match) => {
            const home = clubs.get(match.homeClubId);
            const away = clubs.get(match.awayClubId);
            const result = match.held ? "held" : !match.finished ? "clear" : match.homeGoals! > match.awayGoals! ? "home" : match.homeGoals! < match.awayGoals! ? "away" : "draw";
            return (
              <li key={match.id}>
                <span><TeamBadge teamName={home?.name ?? ""} /> {home?.name}</span>
                <b>{match.held ? "rinv." : match.finished ? `${match.homeGoals}-${match.awayGoals}` : "–"}</b>
                <span><TeamBadge teamName={away?.name ?? ""} /> {away?.name}</span>
                {test && open ? (
                  <div>
                    {([["home", "1"], ["draw", "X"], ["away", "2"], ["held", "Rinviata"]] as const).map(([score, label]) => (
                      <button key={score} type="button" aria-pressed={result === score} disabled={busy} onClick={() => void act({ action: "score", matchId: match.id, score: result === score ? "clear" : score })}>{label}</button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">{tournament.status === "draft" ? "I turni nascono quando apri le iscrizioni." : "Non ci sono altri turni."}</p>}

      {view.lastSettled ? (
        <button type="button" className="danger" disabled={busy} onClick={() => void act({ action: "reopen" }, "Turno riaperto", `Riaprire il turno ${view.lastSettled}? Le eliminazioni di quel turno vengono annullate, insieme ai rientri che ne dipendono.`)}>
          Riapri il turno {view.lastSettled}
        </button>
      ) : null}
    </>
  );
}

function Settings({ view, busy, act }: { view: AdminView; busy: boolean; act: Act }) {
  const { tournament } = view;
  const [name, setName] = useState(tournament.name);
  const [prize, setPrize] = useState(tournament.prizeText);
  const [start, setStart] = useState(tournament.startMatchday ?? 1);
  const draft = tournament.status === "draft";

  return (
    <>
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault();
          void act({ action: "update", name, prizeText: prize, ...(draft && !tournament.isTest ? { startMatchday: start } : {}) }, "Salvato");
        }}
      >
        <label>
          Nome del torneo
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
        </label>
        <label>
          Montepremi (scritto da te, lo vedono i giocatori)
          <textarea value={prize} onChange={(event) => setPrize(event.target.value)} maxLength={300} rows={2} placeholder="Es. 500 € al vincitore" />
        </label>
        {draft && !tournament.isTest ? (
          <label>
            Parte dalla giornata di Serie A
            <input type="number" min={1} max={38} value={start} onChange={(event) => setStart(Number(event.target.value))} />
          </label>
        ) : null}
        <button type="submit" className="primary" disabled={busy}>Salva</button>
      </form>

      {tournament.isTest && !view.started ? (
        <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "fakePlayers", count: 5 }, "Aggiunti 5 giocatori finti")}>Aggiungi 5 giocatori finti</button>
      ) : null}

      {tournament.isTest || draft || view.players.length === 0 ? (
        <button type="button" className="danger" disabled={busy} onClick={() => void act({ action: "delete" }, "Torneo cancellato", `Cancellare «${tournament.name}»? Non si può annullare.`)}>
          Cancella il torneo
        </button>
      ) : null}
    </>
  );
}
