"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { GameTabs, useGameTab, type GameTab } from "@/components/admin/GameTabs";
import { adminSend, STATUS_LABEL } from "@/components/survivor/adminApi";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import { pathPaid, spentText } from "@/lib/admin-games";
import { candidatesFor } from "@/lib/survivor/labels";
import { COMPETITIONS } from "@/lib/survivor/competition";
import { pushToast } from "@/lib/toast";
import type { AdminView } from "@/lib/survivor/views";

type Player = AdminView["players"][number];
type PlayerPath = Player["paths"][number];
type Act = (body: Record<string, unknown>, done?: string, confirm?: string) => Promise<void>;

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

function unpaid(path: PlayerPath) {
  if (path.excluded) return false;
  // La vita da referral non ha quota: restano da pagare solo i suoi rientri.
  return (!path.referral && !path.paid) || path.rebuys.some((rebuy) => !rebuy.paid);
}

/** Come per i giocatori: senza «Ho pagato» un percorso non è in gioco. */
function playing(path: PlayerPath) {
  return path.alive && !path.excluded && !path.unclaimed;
}

const FILTERS = [
  { id: "all", label: "Tutti", match: () => true },
  { id: "unpaid", label: "Da pagare", match: (player: Player) => player.paths.some(unpaid) },
  { id: "alive", label: "In gioco", match: (player: Player) => player.paths.some(playing) },
  { id: "out", label: "Fuori", match: (player: Player) => player.paths.every((path) => !playing(path) && (!path.unclaimed || path.missed)) },
  { id: "nopick", label: "Senza scelta", match: (player: Player) => player.paths.some((path) => path.options.length > 0 && !path.pickClubId) },
] as const;

const INVITE_STATE = {
  gift: "percorso regalato",
  waiting: "non ha ancora premuto «Ho pagato»",
  nogift: "nessun percorso collegato",
} as const;

/** Il torneo scelto, nelle quattro schede di ogni gioco. `settings` è ciò che vale per il gioco, non per il torneo. */
export function SurvivorDesk({ initial, initialTab, settings, fee, archived }: { initial: AdminView; initialTab: GameTab; settings: ReactNode; fee: number | null; archived: boolean }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [tab, setTab] = useGameTab(initialTab);
  const [busy, setBusy] = useState(false);
  const { tournament } = view;

  const act: Act = async (body, done, confirm) => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    try {
      const data = await adminSend({ id: tournament.id, ...body });
      if (data.detail) setView(data.detail);
      if (done) pushToast("ok", done);
      if (body.action === "delete" || (body.action === "archive" && body.archived)) router.push(COMPETITIONS[tournament.competition ?? "serie-a"].adminPath);
      // Il nome compare anche nell'elenco dei tornei in alto, che arriva dalla pagina: si rilegge.
      else if (body.action === "update" || body.action === "archive") router.refresh();
    } catch (error) {
      pushToast("err", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack sv" aria-busy={busy}>
      <p className="sv-status">
        <i data-status={tournament.status}>{STATUS_LABEL[tournament.status]}</i>
        {tournament.isTest ? <i data-status="test">Prova</i> : null}
        {archived ? <i data-status="finished">In archivio</i> : null}
        <span>{view.turn ? `Turno ${view.turn.number}${view.turn.matchday ? ` · Giornata ${view.turn.matchday}` : ""}${tournament.status === "open" ? (view.turn.closed ? " · scelte chiuse" : " · scelte aperte") : ""}` : "Nessun turno"}</span>
      </p>

      {tournament.status === "draft" ? (
        <button type="button" className="primary sv-big" disabled={busy} onClick={() => void act({ action: "open" }, "Iscrizioni aperte", "Aprire le iscrizioni? Il torneo lo vedranno tutti.")}>
          Apri le iscrizioni
        </button>
      ) : null}

      <GameTabs tab={tab} onChange={setTab} />

      {tab === "riepilogo" ? <Overview view={view} busy={busy} act={act} fee={fee} /> : null}
      {tab === "iscritti" ? (
        <>
          <Players view={view} busy={busy} act={act} fee={fee} />
          {view.ranking.length > 0 ? <InviteRanking rows={view.ranking} /> : null}
        </>
      ) : null}
      {tab === "turno" ? <TurnPanel view={view} busy={busy} act={act} /> : null}
      {tab === "impostazioni" ? (
        <>
          <h2 className="sa-cap">Questo torneo</h2>
          <Settings view={view} busy={busy} act={act} archived={archived} />
          {settings}
        </>
      ) : null}
    </div>
  );
}

/** Quante quote ha già pagato una persona, su tutti i suoi percorsi. */
const paidBy = (player: Player) => player.paths.reduce((sum, path) => sum + pathPaid(path), 0);

/** Porta a «Messaggi» con chi non ha scelto già spuntato e il testo pronto: l'invio resta da confermare. */
function NotifyMissing({ view }: { view: AdminView }) {
  if (view.tournament.isTest || view.tournament.status !== "open" || !view.turn || view.turn.closed) return null;
  const group = view.tournament.competition === "premier" ? "lms-todo" : "survivor-todo";
  return <Link className="sa-btn sa-btn-gold" href={`/admin/notifiche?gruppo=${group}`}>Invia notifica a chi non ha scelto</Link>;
}

/** Chi deve ancora pagare e chi non ha scelto. */
function Overview({ view, busy, act, fee }: { view: AdminView; busy: boolean; act: Act; fee: number | null }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const all = view.players.flatMap((player) => player.paths.map((path) => ({ player, path })));

  // Una riga per ogni cifra da incassare: la quota e ogni rientro.
  const due = all.filter((item) => !item.path.excluded && !item.path.missed).flatMap(({ player, path }) => [
    ...(!path.referral && !path.paid
      ? [{ key: path.id, player, path, what: `${path.label} · quota · ${path.missed ? "non ha confermato in tempo: non partecipa" : path.unclaimed ? "non ha ancora premuto «Ho pagato»" : "dice di aver pagato"}`, body: { action: "paid", pathId: path.id, paid: true } }]
      : []),
    ...path.rebuys.filter((rebuy) => !rebuy.paid).map((rebuy) => ({
      key: rebuy.id, player, path, what: `${path.label} · rientro dal turno ${rebuy.eliminatedTurn}`, body: { action: "rebuyPaid", rebuyId: rebuy.id, paid: true },
    })),
  ]);
  const needle = query.trim().toLowerCase();
  const shown = due.filter((item) => !needle || `${item.player.name} ${item.player.email ?? ""}`.toLowerCase().includes(needle));
  const missing = all.filter((item) => item.path.options.length > 0 && !item.path.pickClubId);
  const missingNames = namesWithPaths(missing.map((item) => ({ name: item.player.name, id: item.player.id, label: item.path.label })));

  return (
    <>
      <div className="sv-tiles">
        {([["Iscritti", view.players.length], ["Giocatori in gioco", view.standing.alive], ["Giocatori eliminati", view.standing.out], ["Da incassare", due.length]] as const).map(([label, value]) => (
          <div key={label}><strong>{value}</strong><small>{label}</small></div>
        ))}
      </div>
      {view.standing.live ? <p className="small muted">In gioco ed eliminati sono provvisori finché il turno non si chiude.</p> : null}

      <section className="card stack">
        <h2>Chi deve pagare</h2>
        {due.length === 0 ? <p className="sv-alive">{view.players.length === 0 ? "Ancora nessun iscritto." : "Hanno pagato tutti."}</p> : null}
        {due.length > 0 ? <input type="search" className="sv-search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(20); }} placeholder="Cerca per nome o email" aria-label="Cerca chi deve pagare" /> : null}
        {due.length > 0 && shown.length === 0 ? <p className="muted">Nessuno da incassare con questo nome.</p> : null}
        <ul className="sv-todo">
          {groupByPlayer(shown.slice(0, limit)).map((group) => (
            <li key={group.player.id} className="sv-todo-group">
              <span>
                <strong>{group.player.name} <em className="sv-spent">ha pagato {spentText(paidBy(group.player), fee)}</em></strong>
                {group.player.email ? <small>{group.player.email}</small> : null}
              </span>
              {group.items.map((item) => (
                <div key={item.key} className="sv-todo-row">
                  <small>{item.what}</small>
                  <button type="button" className="primary" disabled={busy} onClick={() => void act(item.body, `${item.player.name}: pagato`)}>Pagato</button>
                  <button type="button" className="danger" disabled={busy} onClick={() => void act({ action: "exclude", pathId: item.path.id, excluded: true }, "Escluso", `Escludere ${item.player.name} (${item.path.label})? Potrai riammetterlo da Iscritti.`)}>Escludi</button>
                </div>
              ))}
            </li>
          ))}
        </ul>
        {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + 20)}>Mostra altri ({shown.length - limit})</button> : null}
      </section>

      {view.turn && !view.turn.closed && view.tournament.status === "open" ? (
        <section className="card stack">
          <h2>Devono ancora scegliere ({missing.length})</h2>
          <p>{view.turn.deadlineAt ? `Si chiude ${WHEN.format(view.turn.deadlineAt)}.` : "Chiudi tu le scelte da «Turno»."}</p>
          {missingNames.length > 0 ? <p className="sv-names">{missingNames.slice(0, 40).join(", ")}{missingNames.length > 40 ? ` e altri ${missingNames.length - 40}` : ""}</p> : null}
          {missing.length > 0 ? <NotifyMissing view={view} /> : null}
        </section>
      ) : null}
    </>
  );
}

/** Chi ha portato più persone: contano solo le quote segnate «Pagato». */
function InviteRanking({ rows }: { rows: AdminView["ranking"] }) {
  const [limit, setLimit] = useState(10);
  return (
    <section className="card stack">
      <h2>Classifica inviti</h2>
      <p className="muted">Conta ogni persona nuova di cui hai segnato «Pagato», una volta sola.</p>
      <ul className="sv-ranking">
        {rows.slice(0, limit).map((row) => (
          <li key={row.playerId}>
            <details>
              <summary>
                <b>{row.position}°</b>
                <span><strong>{row.name}</strong>{row.email ? <small>{row.email}</small> : null}</span>
                <em>{row.confirmed.length}{row.waiting.length > 0 ? <small>+{row.waiting.length} da confermare</small> : null}</em>
              </summary>
              {row.confirmed.length > 0 ? <p>Confermati: {row.confirmed.join(", ")}</p> : null}
              {row.waiting.length > 0 ? <p className="muted">Da confermare: {row.waiting.join(", ")}</p> : null}
            </details>
          </li>
        ))}
      </ul>
      {rows.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + 20)}>Mostra altri ({rows.length - limit})</button> : null}
    </section>
  );
}

function Players({ view, busy, act, fee }: { view: AdminView; busy: boolean; act: Act; fee: number | null }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();
  const active = FILTERS.find((item) => item.id === filter)!;
  // L'elenco serve solo al giocatore aperto.
  const candidates = open ? candidatesFor(view.invitable, open) : [];
  const shown = view.players.filter((player) =>
    active.match(player) && (!needle || `${player.name} ${player.email ?? ""}`.toLowerCase().includes(needle)));
  const names = new Map(view.clubs.map((club) => [club.id, club.name]));
  // Con centinaia di iscritti la pagina resta leggera: il resto si trova con la ricerca.
  const [limit, setLimit] = useState(50);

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
      {view.players.length > 0 && !view.tournament.isTest ? (
        <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "telegramList" }, "Elenco mandato su Telegram")}>Manda l&apos;elenco su Telegram</button>
      ) : null}
      {filter === "nopick" && shown.length > 0 ? <NotifyMissing view={view} /> : null}
      {shown.length === 0 ? <p className="muted">{view.players.length === 0 ? "Ancora nessun iscritto." : "Nessuno con questi filtri."}</p> : null}
      <ul className="user-list">
        {shown.slice(0, limit).map((player) => (
          <li key={player.id} data-open={open === player.id}>
            <button type="button" className="user-head" aria-expanded={open === player.id} onClick={() => setOpen(open === player.id ? null : player.id)}>
              <span className="user-name">
                <strong>{player.name}</strong>
                <span className="sv-dots">
                  {player.paths.map((path) => <i key={path.id} data-state={path.excluded || path.unclaimed ? "excluded" : path.alive ? "alive" : "out"} />)}
                </span>
                {player.paths.some(unpaid) ? <span className="user-tag">Da pagare</span> : null}
                <span className="sv-spent">{spentText(paidBy(player), fee)}</span>
              </span>
              <span className="user-mail">{player.email ?? "Giocatore finto"}</span>
            </button>
            {open === player.id ? (
              <div className="user-panel">
                {player.code || player.invitedBy || player.invited.length > 0 ? (
                  <div className="sv-path">
                    <p><strong>Referral</strong></p>
                    {player.code ? <p>Codice invito <strong>{player.code}</strong></p> : null}
                    {player.invitedBy ? <p>Invitato da <strong>{player.invitedBy}</strong></p> : null}
                    {player.invited.map((item, index) => (
                      <p key={index}>Ha invitato <strong>{item.name}</strong> <small className="muted">· {INVITE_STATE[item.state]}</small></p>
                    ))}
                  </div>
                ) : null}
                {view.tournament.status === "open" && (player.canAddPaid || player.canAddReferral) ? (
                  <div className="sv-path">
                    <p><strong>Aggiungi una vita</strong></p>
                    <div className="user-actions">
                      {player.canAddPaid ? (
                        <button type="button" className="primary" disabled={busy} onClick={() => void act({ action: "addLife", playerId: player.id, referral: false }, "Vita aggiunta: da incassare", `Aggiungere a ${player.name} una vita a pagamento?`)}>A pagamento</button>
                      ) : null}
                      {player.canAddReferral ? (
                        <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "addLife", playerId: player.id, referral: true }, "Vita da referral aggiunta", `Aggiungere a ${player.name} una vita da referral, gratis?`)}>Da referral (gratis)</button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {player.paths.map((path) => (
                  <div key={path.id} className="sv-path">
                    <p>
                      <strong>{path.label}</strong>{" "}
                      <span className={playing(path) ? "sv-alive" : "sv-dead"}>
                        {path.excluded ? "escluso" : path.missed ? "non partecipa" : path.unclaimed ? "in attesa di «Ho pagato»" : path.alive ? "in gioco" : `fuori al turno ${path.eliminatedTurn}`}
                      </span>
                    </p>

                    <p className="muted">Speso su questo percorso: {spentText(pathPaid(path), fee)}</p>
                    {path.referral ? (
                      <p className="sv-free"><span>Da referral</span><strong>Gratis, già a posto</strong></p>
                    ) : (
                      <Paid label="Quota" paid={path.paid} disabled={busy} onToggle={() => void act({ action: "paid", pathId: path.id, paid: !path.paid }, path.paid ? "Segnato da pagare" : "Segnato pagato")} />
                    )}
                    {path.broughtBy ? (
                      <>
                        <p>Grazie all&apos;iscrizione di <strong>{path.broughtBy}</strong></p>
                        <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "unlinkReferral", pathId: path.id }, "Nome tolto", `Togliere ${path.broughtBy} da «${path.label}» di ${player.name}? Il percorso resta.`)}>
                          Togli il nome
                        </button>
                      </>
                    ) : path.referral && candidates.length > 0 ? (
                      <label>
                        Grazie a chi si è iscritto?
                        <select
                          value=""
                          disabled={busy}
                          onChange={(event) => event.target.value && void act({ action: "linkReferral", pathId: path.id, inviteeUserId: event.target.value }, "Nome salvato", `«${path.label}» di ${player.name} è arrivato grazie a ${candidates.find((item) => item.userId === event.target.value)?.name}?`)}
                        >
                          <option value="">Non indicato</option>
                          {candidates.map((item) => <option key={item.userId} value={item.userId}>{item.name}</option>)}
                        </select>
                      </label>
                    ) : null}
                    {path.canBeReferral ? (
                      <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "setReferral", pathId: path.id, referral: true }, "Segnata da referral", `La vita «${path.label}» di ${player.name} viene da un referral? Non andrà più nei pagamenti.`)}>
                        Viene da un referral
                      </button>
                    ) : null}
                    {path.canBePaid ? (
                      <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "setReferral", pathId: path.id, referral: false }, "Segnata a pagamento", `La vita «${path.label}» di ${player.name} diventa a pagamento e va incassata?`)}>
                        Non è un referral: va pagata
                      </button>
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
      {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + 50)}>Mostra altri ({shown.length - limit})</button> : null}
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
  const premier = tournament.competition === "premier";

  return (
    <>
      {view.verdict === "waiting_rebuys" ? <p className="banner ok">Resta un solo giocatore, ma qualcuno può ancora rientrare. Il vincitore arriva alla prossima chiusura.</p> : null}
      {view.verdict === "out_of_turns" && open ? (
        <button type="button" className="primary" disabled={busy} onClick={() => void act({ action: "declare" }, "Torneo concluso", "Dichiarare vincitori alla pari tutti i percorsi ancora in gioco?")}>
          Campionato finito: premia chi è in gioco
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
            {premier
              ? "Chiusura e verdetti sono automatici, con orari e risultati di Sky. Se qualcosa non torna, correggi la partita qui sotto."
              : "Chiusura e verdetti sono automatici, con i risultati di FantaVenti. Rinvii e risultati si correggono in Giornata, toccando la partita."}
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
                <span><SurvivorBadge teamName={home?.name ?? ""} /> {home?.name}</span>
                <b>{match.held ? "rinv." : match.finished ? `${match.homeGoals}-${match.awayGoals}` : "–"}</b>
                <span><SurvivorBadge teamName={away?.name ?? ""} /> {away?.name}</span>
                {test && open ? (
                  <div>
                    {([["home", "1"], ["draw", "X"], ["away", "2"], ["held", "Rinviata"]] as const).map(([score, label]) => (
                      <button key={score} type="button" aria-pressed={result === score} disabled={busy} onClick={() => void act({ action: "score", matchId: match.id, score: result === score ? "clear" : score })}>{label}</button>
                    ))}
                  </div>
                ) : null}
                {premier && !test && open ? <PremierFix matchId={match.id} held={match.held} busy={busy} act={act} /> : null}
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

/** Correzione a mano di una partita di Premier, per quando Sky sbaglia o non risponde. */
function PremierFix({ matchId, held, busy, act }: { matchId: string; held: boolean; busy: boolean; act: Act }) {
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  return (
    <details className="sv-fix">
      <summary>Correggi</summary>
      <div className="user-actions">
        <input type="number" inputMode="numeric" min={0} max={99} value={home} onChange={(event) => setHome(event.target.value)} aria-label="Gol in casa" />
        <input type="number" inputMode="numeric" min={0} max={99} value={away} onChange={(event) => setAway(event.target.value)} aria-label="Gol in trasferta" />
        <button type="button" disabled={busy || home === "" || away === ""} onClick={() => void act({ action: "premierMatch", matchId, goals: [Number(home), Number(away)] }, "Risultato salvato", `Salvare ${home}-${away}? La lettura di Sky non lo cambierà più.`)}>Salva risultato</button>
        <button type="button" aria-pressed={held} disabled={busy} onClick={() => void act({ action: "premierMatch", matchId, held: !held }, held ? "Partita in programma" : "Segnata rinviata")}>Rinviata</button>
        <button type="button" disabled={busy} onClick={() => void act({ action: "premierMatch", matchId, auto: true }, "Torna a seguire Sky")}>Torna automatico</button>
      </div>
    </details>
  );
}

function Settings({ view, busy, act, archived }: { view: AdminView; busy: boolean; act: Act; archived: boolean }) {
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
          {/* RIMANDATO, deciso dal proprietario il 14/12/2026: da fare più avanti, non è un difetto da segnalare nei controlli. Montepremi in denaro con quota d'iscrizione: va verificato con un esperto prima di crescere. */}
          Montepremi (scritto da te, lo vedono i giocatori)
          <textarea value={prize} onChange={(event) => setPrize(event.target.value)} maxLength={300} rows={2} placeholder="Es. 500 € al vincitore" />
        </label>
        {draft && !tournament.isTest ? (
          <label>
            Parte dalla giornata di {COMPETITIONS[tournament.competition ?? "serie-a"].league}
            <input type="number" min={1} max={38} value={start} onChange={(event) => setStart(Number(event.target.value))} />
          </label>
        ) : null}
        <button type="submit" className="primary" disabled={busy}>Salva</button>
      </form>

      {tournament.isTest && !view.started ? (
        <div className="user-actions">
          {[5, 50].map((count) => (
            <button key={count} type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "fakePlayers", count }, `Aggiunti ${count} giocatori finti`)}>Aggiungi {count} finti</button>
          ))}
        </div>
      ) : null}

      {archived ? (
        <button type="button" className="ghost" disabled={busy} onClick={() => void act({ action: "archive", archived: false }, "Tolto dall'archivio", `Togliere «${tournament.name}» dall'archivio? I giocatori lo rivedranno.`)}>
          Togli dall&apos;archivio
        </button>
      ) : draft ? null : (
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => void act({ action: "archive", archived: true }, "Messo in archivio", tournament.status === "open"
            ? `«${tournament.name}» è ancora aperto. Chiuderlo senza vincitori e metterlo in archivio? I giocatori non lo vedranno più.`
            : `Mettere «${tournament.name}» in archivio? I giocatori non lo vedranno più.`)}
        >
          {tournament.status === "open" ? "Chiudi e metti in archivio" : "Metti in archivio"}
        </button>
      )}

      {tournament.isTest || draft || view.players.length === 0 ? (
        <button type="button" className="danger" disabled={busy} onClick={() => void act({ action: "delete" }, "Torneo cancellato", `Cancellare «${tournament.name}»? Non si può annullare.`)}>
          Cancella il torneo
        </button>
      ) : null}
    </>
  );
}

/** Una riga per persona, con sotto i suoi percorsi: il nome non si ripete. */
function groupByPlayer<T extends { player: { id: string } }>(items: T[]) {
  const groups = new Map<string, { player: T["player"]; items: T[] }>();
  for (const item of items) {
    const group: { player: T["player"]; items: T[] } = groups.get(item.player.id) ?? { player: item.player, items: [] };
    group.items.push(item);
    groups.set(item.player.id, group);
  }
  return [...groups.values()];
}

/** Un nome per persona: chi ha più percorsi da scegliere dice quali, «Mario (percorsi 1 e 3)». */
function namesWithPaths(items: { id: string; name: string; label: string }[]) {
  const byPlayer = new Map<string, { name: string; numbers: string[] }>();
  for (const item of items) {
    const kept = byPlayer.get(item.id) ?? { name: item.name, numbers: [] };
    kept.numbers.push(/\d+/.exec(item.label)?.[0] ?? item.label);
    byPlayer.set(item.id, kept);
  }
  return [...byPlayer.values()].map(({ name, numbers }) => {
    if (numbers.length < 2) return name;
    const list = numbers.length === 2 ? numbers.join(" e ") : `${numbers.slice(0, -1).join(", ")} e ${numbers.at(-1)}`;
    return `${name} (percorsi ${list})`;
  });
}
