"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LiveSyncDesk } from "@/components/admin/LiveSyncDesk";
import { LoadedVotes } from "@/components/admin/LoadedVotes";
import { BusyLabel } from "@/components/BusyLabel";
import { WheelPicker } from "@/components/lineups/WheelPicker";
import { useShown } from "@/components/ShowMore";
import { matchBadge, matchState, nextStep, officialVotesFrom, pickCurrentWeek, voteState, weekStatusLabel, type MatchHold, type NextStep } from "@/lib/admin-matchday";
import type { AdminFiledLineup, TestLabSnapshot } from "@/lib/admin-types";
import type { LoadedVoteMatch } from "@/lib/server/loaded-votes";
import { pushToast } from "@/lib/toast";
import { formatNumber } from "@/lib/format-points";

type MatchRow = {
  id: string;
  home: string;
  away: string;
  homeName?: string;
  awayName?: string;
  kickoffAt: string;
  status: string;
  postponed?: boolean;
  hold?: MatchHold;
  homeClubId?: string;
  awayClubId?: string;
  homeGoals: number | null;
  awayGoals: number | null;
};

type ScoreRow = { fantasyTeamId: string; teamName: string; total: number };

type VoteSummary = { rated: number; matches: LoadedVoteMatch[] };

/** Un elenco letto dal server: `null` mentre arriva, un testo se non arriva. */
type Loaded<T> = { data: T | null; error: string | null };

const TABS = [
  { id: "partite", label: "Partite" },
  { id: "voti", label: "Voti" },
  { id: "punteggi", label: "Punteggi" },
  { id: "formazioni", label: "Formazioni" },
] as const;

type Tab = (typeof TABS)[number]["id"];

const HOLDS: { value: MatchHold; label: string }[] = [
  { value: "none", label: "In calendario" },
  { value: "postponed", label: "Rinviata" },
  { value: "suspended", label: "Sospesa" },
];

const STEP_BUTTON: Record<NonNullable<NextStep["action"]>, { idle: string; busy: string; pending: string }> = {
  votes: { idle: "Recupera i voti", busy: "Recupero…", pending: "votes" },
  calculate: { idle: "Calcola ora", busy: "Calcolo…", pending: "score" },
  lineups: { idle: "Guarda chi manca", busy: "Apro…", pending: "" },
};

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Operazione non riuscita.");
  return body;
}

/** Rilegge quando cambia l'indirizzo o dopo un'azione; intanto non mostra i dati di un'altra giornata. */
function useLoaded<T>(url: string | null, stamp: number, pick: (body: never) => T): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { url: string | null }>({ url: null, data: null, error: null });
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    void fetch(url)
      .then((response) => readJson<never>(response))
      .then((body) => {
        if (!cancelled) setState({ url, data: pick(body), error: null });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setState({ url, data: null, error: cause instanceof Error ? cause.message : "Dati non disponibili." });
      });
    return () => {
      cancelled = true;
    };
    // `pick` è una funzione scritta sul posto: contano solo indirizzo e ricarica.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, stamp]);
  return state.url === url ? state : { data: null, error: null };
}

function points(value: number) {
  return formatNumber(value);
}

function holdOf(match: MatchRow): MatchHold {
  if (match.hold === "postponed" || match.hold === "suspended") return match.hold;
  return match.postponed ? "postponed" : "none";
}

/** Prima di così i voti possono ancora arrivare da soli, con il risultato. */
const SCORE_AFTER = 3 * 60 * 60 * 1000;

/** Il risultato scritto a mano, per quando non arriva da solo o è sbagliato. */
function ScoreForm({ match, busy, disabled, onSave }: { match: MatchRow; busy: boolean; disabled: boolean; onSave: (home: number, away: number) => void }) {
  const [home, setHome] = useState(match.homeGoals == null ? "" : String(match.homeGoals));
  const [away, setAway] = useState(match.awayGoals == null ? "" : String(match.awayGoals));
  const valid = /^\d{1,2}$/.test(home) && /^\d{1,2}$/.test(away);
  return (
    <form
      className="gd-score"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSave(Number(home), Number(away));
      }}
    >
      <label><span>{match.homeName ?? match.home}</span><input inputMode="numeric" maxLength={2} value={home} onChange={(event) => setHome(event.target.value.trim())} /></label>
      <label><span>{match.awayName ?? match.away}</span><input inputMode="numeric" maxLength={2} value={away} onChange={(event) => setAway(event.target.value.trim())} /></label>
      <button className="sa-btn sa-btn-line" type="submit" disabled={disabled || !valid} aria-busy={busy}>
        <BusyLabel pending={busy} idle="Salva risultato" busy="Salvo…" />
      </button>
    </form>
  );
}

const title = (match: MatchRow) => `${match.homeName ?? match.home} – ${match.awayName ?? match.away}`;

function holdLabel(hold: MatchHold) {
  if (hold === "postponed") return "rinviata";
  if (hold === "suspended") return "sospesa";
  return "in calendario";
}

function Waiting({ state, empty }: { state: Loaded<unknown[]>; empty: string }) {
  if (state.error) return <p className="gd-message" data-tone="bad" role="alert">{state.error}</p>;
  if (!state.data) return <div className="sa-skeleton" role="status" aria-label="Caricamento" />;
  return state.data.length === 0 ? <p className="sa-muted gd-empty">{empty}</p> : null;
}

export function MatchdayDesk({ initial }: { initial: TestLabSnapshot }) {
  const weeksAtStart = initial.gameweeks;
  const [weeks, setWeeks] = useState(weeksAtStart);
  const [gameweekId, setGameweekId] = useState(() => pickCurrentWeek(weeksAtStart)?.id ?? "");
  const [leagueId, setLeagueId] = useState(initial.leagues[0]?.id ?? "");
  const [tab, setTab] = useState<Tab>("partite");
  const [picking, setPicking] = useState(false);
  const [openMatch, setOpenMatch] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const flight = useRef(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [stamp, setStamp] = useState(0);
  const refresh = useCallback(() => setStamp((value) => value + 1), []);

  const index = weeks.findIndex((week) => week.id === gameweekId);
  const gameweek = weeks[index] ?? null;
  const closed = gameweek?.status === "scored" || gameweek?.status === "final";
  const now = Date.now();
  const week = gameweekId ? encodeURIComponent(gameweekId) : "";
  const inLeague = week && leagueId ? `leagueId=${encodeURIComponent(leagueId)}&gameweekId=${week}` : "";

  const matches = useLoaded<MatchRow[]>(week ? `/api/admin/matches?gameweekId=${week}` : null, stamp, (body: { matches: MatchRow[] }) => body.matches);
  const votes = useLoaded<VoteSummary>(week ? `/api/admin/loaded-votes?gameweekId=${week}` : null, stamp, (body: VoteSummary) => body);
  const scores = useLoaded<ScoreRow[]>(
    tab === "punteggi" && inLeague ? `/api/admin/gameweek-scores?${inLeague}` : null,
    stamp,
    (body: { scores: ScoreRow[] }) => body.scores,
  );
  const lineups = useLoaded<AdminFiledLineup[]>(
    tab === "formazioni" && inLeague ? `/api/admin/lineups?${inLeague}` : null,
    stamp,
    (body: { lineups: AdminFiledLineup[] }) => body.lineups,
  );

  const votesByMatch = useMemo(() => new Map((votes.data?.matches ?? []).map((match) => [match.id, match])), [votes.data]);
  const ranking = useMemo(
    () => [...(scores.data ?? [])].sort((left, right) => right.total - left.total || left.teamName.localeCompare(right.teamName, "it")),
    [scores.data],
  );
  const filing = useMemo(
    () => [...(lineups.data ?? [])].sort((left, right) => Number(left.filed) - Number(right.filed) || left.teamName.localeCompare(right.teamName, "it")),
    [lineups.data],
  );
  const rankingList = useShown(ranking);
  const filingList = useShown(filing);
  const states = (matches.data ?? []).map((match) => matchState({ ...match, hold: holdOf(match) }, now));
  const played = states.filter((state) => state === "played" || state === "finished").length;
  const voteStates = (matches.data ?? []).map((match) => voteState(votesByMatch.get(match.id)));
  const withVotes = voteStates.filter((state) => state === "official").length;
  const provisional = voteStates.filter((state) => state === "provisional").length;
  const expected = (matches.data ?? []).filter((match) => holdOf(match) === "none");
  const officialAt = expected.length > 0 ? WHEN.format(new Date(officialVotesFrom(expected.map((match) => match.kickoffAt)))) : null;

  function chooseWeek(id: string) {
    setGameweekId(id);
    setOpenMatch(null);
    setNotice(null);
    setPicking(false);
  }

  async function run(label: string, question: string | null, task: () => Promise<string>) {
    if (flight.current) return;
    flight.current = true;
    setPending(label);
    try {
      if (question && !window.confirm(question)) return;
      setNotice(null);
      const text = await task();
      setNotice({ tone: "ok", text });
      pushToast("ok", text);
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "Operazione non riuscita.";
      setNotice({ tone: "bad", text });
      pushToast("err", text);
    } finally {
      flight.current = false;
      setPending(null);
    }
  }

  async function post<T>(url: string, body: unknown) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return readJson<T>(response);
  }

  function importVotes() {
    return run("votes", null, async () => {
      const body = await post<{ votes: { synced: { players: number }[]; scored: number[]; errors: { message: string }[] } }>(
        "/api/admin/process-matchday",
        { leagueId },
      );
      refresh();
      const players = body.votes.synced.reduce((sum, match) => sum + match.players, 0);
      if (body.votes.errors.length > 0) throw new Error(body.votes.errors[0]?.message ?? "Recupero voti non riuscito.");
      if (body.votes.synced.length === 0) {
        return "Nessun voto ufficiale nuovo: il turno non è concluso, i voti non sono completi o sono già salvati.";
      }
      const scored = [...new Set(body.votes.scored)];
      return scored.length > 0
        ? `Voti recuperati per ${players} calciatori. Classifica aggiornata per le giornate ${scored.join(", ")}.`
        : `Voti recuperati per ${players} calciatori. La classifica si aggiorna quando la giornata è completa.`;
    });
  }

  function recalculate() {
    if (!gameweek) return;
    const question = closed
      ? `Ricalcolare la giornata ${gameweek.number} già chiusa? Punteggi e classifica di questa giornata vengono riscritti.`
      : `Calcolare punteggi e classifica della giornata ${gameweek.number}?`;
    return run("score", question, async () => {
      if (closed) {
        const body = await post<{ gameweekNumber?: number; teams?: number }>("/api/admin/match-control", { action: "recalculate", gameweekId });
        refresh();
        return `Giornata ${body.gameweekNumber ?? gameweek.number} ricalcolata: ${body.teams ?? 0} squadre in classifica.`;
      }
      const body = await post<{ gameweekNumber: number; teams: number; skipped?: boolean }>("/api/admin/calculate-gameweek", { leagueId, gameweekId });
      refresh();
      setWeeks((current) => current.map((item) => item.id === gameweekId ? { ...item, status: "scored" } : item));
      if (body.skipped) return `Giornata ${body.gameweekNumber}: nessuna squadra nuova da calcolare.`;
      return `Giornata ${body.gameweekNumber} calcolata: ${body.teams} squadre in classifica.`;
    });
  }

  function setHold(match: MatchRow, hold: MatchHold) {
    if (hold === holdOf(match)) return;
    return run("hold", `Segnare ${title(match)} come ${holdLabel(hold)}?`, async () => {
      const body = await post<{ hold: MatchHold }>("/api/admin/match-control", { action: "hold", matchId: match.id, hold });
      refresh();
      if (body.hold === "suspended") return `${title(match)} sospesa: la giornata non la aspetta, nelle leghe vale 6 politico o S.V.`;
      if (body.hold === "postponed") return `${title(match)} rinviata: la giornata non la aspetta, nelle leghe vale 6 politico o S.V.`;
      return `${title(match)} di nuovo in calendario. Se i voti del recupero sono già importati, lancia il ricalcolo parziale o totale.`;
    });
  }

  function saveScore(match: MatchRow, home: number, away: number) {
    return run("goals", `Salvare ${title(match)} ${home}-${away} come risultato finale?`, async () => {
      await post("/api/admin/matches", { matchId: match.id, status: "finished", homeGoals: home, awayGoals: away });
      refresh();
      return `${title(match)}: risultato ${home}-${away} salvato.`;
    });
  }

  function recalculatePartial(match: MatchRow) {
    if (!gameweek || !closed) return;
    const question = `Ricalcolare solo le squadre che schierano un calciatore di ${match.homeName ?? match.home} o ${match.awayName ?? match.away}? Il resto della giornata ${gameweek.number} resta com'è.`;
    return run("partial", question, async () => {
      const body = await post<{ gameweekNumber?: number; teams?: number; skipped?: boolean; reason?: string | null }>("/api/admin/match-control", {
        action: "recalculate-partial",
        gameweekId,
        clubIds: [match.homeClubId, match.awayClubId].filter(Boolean),
      });
      refresh();
      if (body.skipped) return body.reason ?? "Ricalcolo parziale non eseguito: ci sono ancora partite aperte.";
      return `Ricalcolo parziale giornata ${body.gameweekNumber ?? gameweek.number}: ${body.teams ?? 0} squadre aggiornate.`;
    });
  }

  if (!gameweek) return <p className="sa-muted">Nessuna giornata in calendario.</p>;

  const deadlinePassed = new Date(gameweek.deadlineAt).getTime() <= now;
  // Senza partite e voti letti non si consiglia niente: meglio aspettare che sbagliare.
  const step = matches.data && votes.data
    ? nextStep({
      week: gameweek,
      matches: matches.data.map((match, position) => ({ ...match, hold: holdOf(match), votes: voteStates[position] })),
      now,
    })
    : null;
  // Il calcolo parte da una lega creata da chi lo chiede.
  const stepAction = step?.action === "calculate" && !leagueId ? null : step?.action ?? null;

  function doStep(action: NonNullable<NextStep["action"]>) {
    if (action === "votes") return void importVotes();
    if (action === "calculate") return void recalculate();
    setTab("formazioni");
  }
  const leaguePicker = initial.leagues.length === 0 ? (
    <p className="sa-muted gd-empty">Punteggi e formazioni si vedono per le leghe che hai creato tu. <Link href="/leghe">Vai alle leghe</Link></p>
  ) : (
    <label className="gd-select">
      <span>Lega</span>
      <select value={leagueId} onChange={(event) => setLeagueId(event.target.value)}>
        {initial.leagues.map((league) => <option key={league.id} value={league.id}>{league.name}</option>)}
      </select>
    </label>
  );

  return (
    <div className="db gd">
      <div className="gd-week">
        <button type="button" aria-label="Giornata precedente" disabled={index <= 0} onClick={() => chooseWeek(weeks[index - 1].id)}>‹</button>
        <button type="button" className="gd-week-name" aria-haspopup="dialog" onClick={() => setPicking(true)}>
          <strong>Giornata {gameweek.number}</strong>
          <small>{weekStatusLabel(gameweek.status, deadlinePassed)} · {deadlinePassed ? "chiusa" : "chiude"} {WHEN.format(new Date(gameweek.deadlineAt))}</small>
        </button>
        <button type="button" aria-label="Giornata successiva" disabled={index >= weeks.length - 1} onClick={() => chooseWeek(weeks[index + 1].id)}>›</button>
      </div>

      {step ? (
        <section className="sa-card db-panel gd-next" data-tone={step.tone} aria-label="Cosa fare adesso">
          <div>
            <strong>{step.title}</strong>
            <p>{step.text}</p>
          </div>
          {stepAction ? (
            <button
              className={`sa-btn ${stepAction === "lineups" ? "sa-btn-dark" : "sa-btn-gold"}`}
              type="button"
              disabled={pending !== null}
              aria-busy={pending === STEP_BUTTON[stepAction].pending}
              onClick={() => doStep(stepAction)}
            >
              <BusyLabel pending={pending === STEP_BUTTON[stepAction].pending} idle={STEP_BUTTON[stepAction].idle} busy={STEP_BUTTON[stepAction].busy} />
            </button>
          ) : null}
        </section>
      ) : matches.error || votes.error ? null : <div className="sa-skeleton" role="status" aria-label="Caricamento" />}

      {notice ? <p className="gd-message" data-tone={notice.tone} role={notice.tone === "bad" ? "alert" : "status"}>{notice.text}</p> : null}

      <ul className="db-tiles">
        <li><b>{matches.data ? played : "—"}{matches.data ? <span>/{matches.data.length}</span> : null}</b><small>Partite giocate</small></li>
        <li><b className={withVotes > 0 ? "sa-ok" : undefined}>{votes.data && matches.data ? withVotes : "—"}{votes.data && matches.data ? <span>/{expected.length}</span> : null}</b><small>Voti caricati</small></li>
        <li><b>{votes.data && matches.data ? provisional : "—"}</b><small>Solo provvisori</small></li>
      </ul>

      <div className="gd-tabs" role="tablist" aria-label="Sezioni della giornata">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => { setTab(item.id); setNotice(null); }}>{item.label}</button>
        ))}
      </div>

      {tab === "partite" ? (
        <section className="sa-card db-panel" role="tabpanel" aria-label="Partite">
          <Waiting state={matches} empty="Questa giornata non ha partite in calendario." />
          {matches.data && matches.data.length > 0 ? (
            <ul className="gd-list">
              {matches.data.map((match, position) => {
                const state = states[position];
                const counts = votesByMatch.get(match.id);
                const votesAt = voteStates[position];
                const badge = matchBadge(state, votesAt);
                const shown = votesAt === "provisional"
                  ? [counts?.homeProvisional, counts?.awayProvisional]
                  : votesAt === "none" ? null : [counts?.homeVotes, counts?.awayVotes];
                const open = openMatch === match.id;
                const scored = match.homeGoals != null && match.awayGoals != null;
                return (
                  <li key={match.id}>
                    <button type="button" className="gd-match" aria-expanded={open} onClick={() => setOpenMatch(open ? null : match.id)}>
                      <span className="gd-teams">
                        <strong>{title(match)}</strong>
                        <small>{WHEN.format(new Date(match.kickoffAt))}{shown ? ` · ${shown[0]} + ${shown[1]} voti` : ""}</small>
                      </span>
                      <span className="gd-result">
                        {scored ? <b>{match.homeGoals}-{match.awayGoals}</b> : null}
                        <small data-tone={badge.tone}>{badge.label}</small>
                      </span>
                      <span className="sa-chevron" aria-hidden="true">›</span>
                    </button>
                    {open ? (
                      <div className="gd-edit">
                        <div className="gd-choice" role="group" aria-label={`Stato di ${title(match)}`}>
                          {HOLDS.map((hold) => (
                            <button key={hold.value} type="button" aria-pressed={holdOf(match) === hold.value} disabled={pending !== null} onClick={() => void setHold(match, hold.value)}>
                              {hold.label}
                            </button>
                          ))}
                        </div>
                        <p className="db-note">Rinviata o sospesa: la giornata non la aspetta e ogni lega dà a quei calciatori 6 politico o S.V.</p>
                        {holdOf(match) === "none" && now - new Date(match.kickoffAt).getTime() > SCORE_AFTER ? (
                          <>
                            <ScoreForm
                              key={`${match.id}:${match.homeGoals}:${match.awayGoals}`}
                              match={match}
                              busy={pending === "goals"}
                              disabled={pending !== null}
                              onSave={(home, away) => void saveScore(match, home, away)}
                            />
                            <p className="db-note">Il risultato arriva da solo con i voti: scrivilo qui solo se manca o è sbagliato. Serve a Survivor.</p>
                          </>
                        ) : null}
                        {closed && holdOf(match) === "none" ? (
                          <button className="sa-btn sa-btn-line" type="button" disabled={pending !== null} aria-busy={pending === "partial"} onClick={() => void recalculatePartial(match)}>
                            <BusyLabel pending={pending === "partial"} idle="Ricalcolo parziale" busy="Ricalcolo…" />
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}

      {tab === "voti" ? (
        <section className="sa-card db-panel" role="tabpanel" aria-label="Voti">
          <div className="gd-actions">
            <button className="sa-btn sa-btn-gold" type="button" disabled={pending !== null} aria-busy={pending === "votes"} onClick={() => void importVotes()}>
              <BusyLabel pending={pending === "votes"} idle="Recupera i voti" busy="Recupero…" />
            </button>
            <Link className="sa-btn sa-btn-dark" href="/admin/import-voti">Carica un file</Link>
          </div>
          <p className="db-note">
            I voti provvisori arrivano a partita finita. Diventano «caricati», cioè ufficiali, {officialAt ? officialAt : "dalle 08:00 dopo il turno"}: solo quelli contano per il calcolo.
          </p>
          <LoadedVotes gameweekId={gameweekId} reloadToken={stamp} embedded />
        </section>
      ) : null}

      {tab === "punteggi" ? (
        <section className="sa-card db-panel" role="tabpanel" aria-label="Punteggi">
          {leaguePicker}
          {leagueId ? (
            <>
              <button className={`sa-btn ${closed ? "sa-btn-line" : "sa-btn-gold"}`} type="button" disabled={pending !== null} aria-busy={pending === "score"} onClick={() => void recalculate()}>
                <BusyLabel pending={pending === "score"} idle={closed ? "Ricalcolo totale" : "Calcola punteggi e classifica"} busy="Calcolo…" />
              </button>
              <p className="db-note">{closed ? "Giornata già calcolata: il ricalcolo totale riscrive tutte le squadre." : "Servono i voti delle partite giocate. Le rinviate non bloccano."}</p>
              <Waiting state={scores} empty="Ancora nessun punteggio per questa giornata." />
              {ranking.length > 0 ? (
                <ol className="gd-list">
                  {rankingList.shown.map((row, position) => (
                    <li key={row.fantasyTeamId} className="gd-row">
                      <span className="gd-rank">{position + 1}</span>
                      <span className="sa-grow db-name">{row.teamName}</span>
                      <b>{points(row.total)}</b>
                    </li>
                  ))}
                </ol>
              ) : null}
              {rankingList.more}
            </>
          ) : null}
        </section>
      ) : null}

      {tab === "formazioni" ? (
        <section className="sa-card db-panel" role="tabpanel" aria-label="Formazioni">
          {leaguePicker}
          {leagueId ? (
            <>
              <Waiting state={lineups} empty="In questa lega non c'è ancora nessuna squadra." />
              {filing.length > 0 ? (
                <>
                  <p className="db-note">{filing.filter((lineup) => lineup.filed).length} consegnate su {filing.length}.</p>
                  <ul className="gd-list">
                    {filingList.shown.map((lineup) => (
                      <li key={lineup.fantasyTeamId} className="gd-row">
                        <span className="sa-grow gd-teams">
                          <strong className="db-name">{lineup.teamName}</strong>
                          <small>{lineup.displayName}</small>
                        </span>
                        {lineup.filed
                          ? <span className="sa-ok">{lineup.savedAt ? WHEN.format(new Date(lineup.savedAt)) : "Consegnata"}</span>
                          : <span className="sa-bad">Manca</span>}
                      </li>
                    ))}
                  </ul>
                  {filingList.more}
                </>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}

      <LiveSyncDesk onDone={refresh} />

      {picking ? (
        <WheelPicker
          title="Giornata"
          items={weeks.map((item) => ({
            id: item.id,
            label: `Giornata ${item.number}`,
            badge: String(item.number),
            sub: weekStatusLabel(item.status, new Date(item.deadlineAt).getTime() <= now),
          }))}
          selectedId={gameweekId}
          confirmLabel="Apri"
          confirmOnActiveTap
          onConfirm={chooseWeek}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </div>
  );
}
