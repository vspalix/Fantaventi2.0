"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useShown } from "@/components/ShowMore";
import {
  leagueAdvice,
  leaguePast,
  leagueWhen,
  teamPill,
  weekScored,
  type LeagueAction,
  type LeaguePageData,
  type LeagueTeam,
  type LeagueWeek,
} from "@/lib/admin-leagues";
import { COMPETITION_FORMATS } from "@/lib/league-rules";
import { pushToast } from "@/lib/toast";

const TABS = [
  { id: "squadre", label: "Squadre" },
  { id: "punteggi", label: "Punteggi" },
  { id: "gestione", label: "Gestione" },
] as const;

type Tab = (typeof TABS)[number]["id"];

/** Oltre queste squadre serve cercare. */
const SEARCH_FROM = 12;

type Run = (question: string, action: LeagueAction, done: string) => void;

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Operazione non riuscita.");
  return body;
}

function points(value: number) {
  return value.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function Teams({ league, week, now, onPick }: { league: LeaguePageData; week: LeagueWeek | null; now: number; onPick: (team: LeagueTeam) => void }) {
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLocaleLowerCase("it");
  const found = wanted
    ? league.teams.filter((team) => `${team.name} ${team.person}`.toLocaleLowerCase("it").includes(wanted))
    : league.teams;
  const list = useShown(found);
  const admins = new Set(league.delegates.map((delegate) => delegate.userId));
  return (
    <>
      {league.teams.length > SEARCH_FROM ? (
        <input className="adl-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cerca squadra o persona" aria-label="Cerca squadra o persona" autoComplete="off" />
      ) : null}
      <section className="sa-card db-panel" role="tabpanel" aria-label="Squadre">
        {found.length === 0 ? <p className="sa-muted gd-empty">{wanted ? "Nessuna squadra trovata." : "Nessuna squadra in questa lega."}</p> : (
          <ul className="gd-list">
            {list.shown.map((team) => {
              const pill = teamPill(team, week, now);
              return (
                <li key={team.id}>
                  <button type="button" className="adl-row" aria-haspopup="dialog" onClick={() => onPick(team)}>
                    <span className="gd-teams">
                      <strong>{team.name}</strong>
                      <small>{team.person}{team.userId === league.owner.userId ? " · ha creato la lega" : admins.has(team.userId) ? " · admin" : ""}</small>
                    </span>
                    <span className="adl-pill" data-tone={pill.tone}>{pill.label}</span>
                    <span className="sa-chevron" aria-hidden="true">›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {list.more}
        {week && found.length > 0 ? <p className="db-note">Accanto a ogni squadra: la formazione della giornata {week.number}.</p> : null}
      </section>
    </>
  );
}

type Score = { fantasyTeamId: string; total: number };

function Scores({ league, stamp }: { league: LeaguePageData; stamp: number }) {
  const scored = league.weeks.filter((week) => weekScored(week.status));
  const [chosen, setChosen] = useState<string | null>(null);
  const index = chosen ? Math.max(0, scored.findIndex((week) => week.id === chosen)) : scored.length - 1;
  const week = scored[index] ?? null;
  const weekId = week?.id ?? null;
  const [state, setState] = useState<{ weekId: string | null; scores: Score[] | null; error: string | null }>({ weekId: null, scores: null, error: null });

  useEffect(() => {
    if (!weekId) return;
    let cancelled = false;
    void fetch(`/api/admin/leagues/${league.id}/scores?gameweekId=${encodeURIComponent(weekId)}`)
      .then((response) => readJson<{ scores: Score[] }>(response))
      .then((body) => {
        if (!cancelled) setState({ weekId, scores: body.scores, error: null });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setState({ weekId, scores: null, error: cause instanceof Error ? cause.message : "Punteggi non disponibili." });
      });
    return () => {
      cancelled = true;
    };
  }, [league.id, weekId, stamp]);

  const current = state.weekId === weekId ? state : { scores: null, error: null };
  const names = new Map(league.teams.map((team) => [team.id, team.name]));
  const ranking = [...(current.scores ?? [])]
    .filter((score) => names.has(score.fantasyTeamId))
    .sort((left, right) => right.total - left.total || names.get(left.fantasyTeamId)!.localeCompare(names.get(right.fantasyTeamId)!, "it"));
  const list = useShown(ranking);
  // Chi non ha punti in questa giornata (per esempio è entrato dopo) si vede lo stesso, in fondo.
  const without = ranking.length > 0 ? league.teams.filter((team) => !ranking.some((score) => score.fantasyTeamId === team.id)) : [];

  if (!week) {
    return (
      <section className="sa-card db-panel" role="tabpanel" aria-label="Punteggi">
        <p className="sa-muted gd-empty">Nessuna giornata calcolata in questa lega.</p>
      </section>
    );
  }
  return (
    <>
      <div className="gd-week">
        <button type="button" aria-label="Giornata precedente" disabled={index <= 0} onClick={() => setChosen(scored[index - 1].id)}>‹</button>
        <span className="adl-week"><strong>Giornata {week.number}</strong><small>Calcolata</small></span>
        <button type="button" aria-label="Giornata successiva" disabled={index >= scored.length - 1} onClick={() => setChosen(scored[index + 1].id)}>›</button>
      </div>
      <section className="sa-card db-panel" role="tabpanel" aria-label={`Punteggi della giornata ${week.number}`}>
        {current.error ? <p className="gd-message" data-tone="bad" role="alert">{current.error}</p> : null}
        {!current.scores && !current.error ? <div className="sa-skeleton" role="status" aria-label="Caricamento" /> : null}
        {current.scores && ranking.length === 0 ? <p className="sa-muted gd-empty">Nessun punteggio in questa giornata.</p> : null}
        {ranking.length > 0 ? (
          <ol className="gd-list">
            {list.shown.map((score, position) => (
              <li className="gd-row" key={score.fantasyTeamId}>
                <span className="gd-rank">{position + 1}</span>
                <span className="sa-grow">{names.get(score.fantasyTeamId)}</span>
                <b>{points(score.total)}</b>
              </li>
            ))}
          </ol>
        ) : null}
        {list.more}
        {without.length > 0 ? <p className="db-note">Senza punteggio: {without.map((team) => team.name).join(", ")}.</p> : null}
        <p className="db-note">Fantapunti della sola giornata, con le regole di questa lega.</p>
      </section>
    </>
  );
}

function Management({ league, pending, run }: { league: LeaguePageData; pending: boolean; run: Run }) {
  const history = useShown(league.interventions, 10);
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(league.joinCode);
      pushToast("ok", "Codice copiato.");
    } catch {
      pushToast("err", "Copia non riuscita: seleziona il codice a mano.");
    }
  }
  const seats = league.enrollment === "closed" && league.maxMembers !== null ? ` · ${league.teams.length} su ${league.maxMembers}` : "";
  return (
    <div className="adl-stack" role="tabpanel" aria-label="Gestione">
      <section className="sa-card db-panel" aria-label="Codice invito">
        <header><h2 className="sa-cap">Codice invito</h2></header>
        <p className="adl-code">{league.joinCode}</p>
        <div className="gd-actions">
          <button className="sa-btn sa-btn-dark" type="button" onClick={() => void copyCode()}>Copia</button>
          <button
            className="sa-btn sa-btn-line"
            type="button"
            disabled={pending}
            onClick={() => run(`Cambiare il codice invito di «${league.name}»? Quello vecchio smette di funzionare.`, { type: "code" }, "Codice invito cambiato.")}
          >
            Cambia codice
          </button>
        </div>
      </section>

      <section className="sa-card db-panel" aria-label="Admin della lega">
        <header><h2 className="sa-cap">Admin della lega</h2></header>
        <ul className="gd-list">
          <li className="gd-row"><span className="sa-grow">{league.owner.name}</span><span className="sa-muted">ha creato la lega</span></li>
          {league.delegates.map((delegate) => (
            <li className="gd-row" key={delegate.userId}>
              <span className="sa-grow">{delegate.name}</span>
              <button
                className="sa-text-btn"
                type="button"
                disabled={pending}
                onClick={() => run(`Togliere ${delegate.name} dagli admin di «${league.name}»?`, { type: "revoke", userId: delegate.userId }, `${delegate.name} non è più admin.`)}
              >
                Togli
              </button>
            </li>
          ))}
        </ul>
        <p className="db-note">Per nominarne un altro, tocca la sua squadra in «Squadre».</p>
      </section>

      <section className="sa-card db-panel" aria-label="Impostazioni">
        <dl className="db-facts">
          <div><dt>Iscrizioni</dt><dd>{league.enrollment === "open" ? "Aperte" : "Chiuse"}{seats}</dd></div>
          <div><dt>Visibilità</dt><dd>{league.visibility === "public" ? "Pubblica" : "Privata"}</dd></div>
        </dl>
        <Link className="sa-btn sa-btn-line" href={`/leghe/${league.id}?tab=lega`}>Regole e impostazioni</Link>
      </section>

      <section className="sa-card db-panel" aria-label="Interventi fatti">
        <header><h2 className="sa-cap">Interventi fatti</h2></header>
        {!league.historyReady ? <p className="sa-muted gd-empty">Lo storico non si legge adesso.</p>
          : league.interventions.length === 0 ? <p className="sa-muted gd-empty">Ancora nessuno.</p> : (
            <ul className="gd-list">
              {history.shown.map((entry) => (
                <li className="gd-row" key={entry.id}>
                  <span className="gd-teams">
                    <strong className={entry.undone ? "adl-undone" : undefined}>{entry.label}</strong>
                    <small>{leaguePast(entry.createdAt)} · {entry.adminName}{entry.undone ? " · annullato" : ""}</small>
                  </span>
                  {entry.undoable ? (
                    <button className="sa-text-btn" type="button" disabled={pending} onClick={() => run(`Annullare «${entry.label}»?`, { type: "undo", entryId: entry.id }, "Intervento annullato.")}>
                      Annulla
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        {history.more}
      </section>
    </div>
  );
}

function TeamSheet({ league, week, team, now, pending, run, onClose }: {
  league: LeaguePageData;
  week: LeagueWeek | null;
  team: LeagueTeam;
  now: number;
  pending: boolean;
  run: Run;
  onClose: () => void;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sheet.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isOwner = team.userId === league.owner.userId;
  const isAdmin = league.delegates.some((delegate) => delegate.userId === team.userId);
  const pill = teamPill(team, week, now);
  const lineup = !week
    ? null
    : team.origin === "user" ? `formazione G${week.number} consegnata ${team.savedAt ? leagueWhen(team.savedAt) : ""}`
      : team.origin === "office" ? `formazione G${week.number} d'ufficio`
        : `formazione G${week.number} mancante`;

  return (
    <div className="adl-dim" onClick={onClose}>
      <div className="adl-sheet" role="dialog" aria-modal="true" aria-label={team.name} tabIndex={-1} ref={sheet} onClick={(event) => event.stopPropagation()}>
        <div className="adl-sheet-head">
          <div>
            <h2>{team.name}</h2>
            <p className="sa-muted">{team.person}{lineup ? <> · <span className={pill.tone === "muted" ? undefined : `sa-${pill.tone}`}>{lineup}</span></> : null}</p>
          </div>
          <button className="sa-text-btn" type="button" onClick={onClose}>Chiudi</button>
        </div>
        {isOwner ? <p className="sa-muted">Ha creato la lega: è admin e non si può togliere.</p> : (
          <>
            <button
              className="adl-action"
              type="button"
              disabled={pending}
              onClick={() => (isAdmin
                ? run(`Togliere ${team.person} dagli admin di «${league.name}»?`, { type: "revoke", userId: team.userId }, `${team.person} non è più admin.`)
                : run(`Rendere ${team.person} admin di «${league.name}»? Potrà cambiare regole e impostazioni di questa lega.`, { type: "grant", userId: team.userId }, `${team.person} ora è admin della lega.`))}
            >
              <span>
                <strong>{isAdmin ? "Togli da admin" : "Rendi admin della lega"}</strong>
                <small>{isAdmin ? "Torna un partecipante come gli altri" : "Potrà cambiare le regole"}</small>
              </span>
              <span className="sa-chevron" aria-hidden="true">›</span>
            </button>
            <button
              className="adl-action"
              data-danger="true"
              type="button"
              disabled={pending}
              onClick={() => run(
                `Togliere «${team.name}» (${team.person}) da «${league.name}»? Sparisce dalla classifica e dal calendario di questa lega. Puoi rimetterla da Gestione, «Interventi fatti».`,
                { type: "expel", fantasyTeamId: team.id },
                `«${team.name}» tolta dalla lega.`,
              )}
            >
              <span>
                <strong>Togli dalla lega</strong>
                <small>Chiede conferma, si può annullare</small>
              </span>
              <span className="sa-chevron" aria-hidden="true">›</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function LeagueDesk({ initial }: { initial: LeaguePageData }) {
  const [league, setLeague] = useState(initial);
  const [tab, setTab] = useState<Tab>("squadre");
  const [picked, setPicked] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [stamp, setStamp] = useState(0);
  const flight = useRef(false);
  const closeSheet = useRef(() => setPicked(null)).current;

  const now = Date.now();
  const week = league.week && league.week.number >= league.from && league.week.number <= league.to ? league.week : null;
  const filed = league.teams.filter((team) => team.origin === "user").length;
  const advice = leagueAdvice({ teams: league.teams.length, filed, from: league.from, to: league.to, week: league.week, now });
  const format = COMPETITION_FORMATS.find((item) => item.id === league.format)?.label ?? league.format;
  const team = league.teams.find((item) => item.id === picked) ?? null;

  const run: Run = (question, action, done) => {
    if (flight.current) return;
    flight.current = true;
    if (!window.confirm(question)) {
      flight.current = false;
      return;
    }
    setPending(true);
    setNotice(null);
    void fetch(`/api/admin/leagues/${league.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
    })
      .then((response) => readJson<{ league: LeaguePageData | null }>(response))
      .then((body) => {
        if (body.league) setLeague(body.league);
        setStamp((value) => value + 1);
        setNotice({ tone: "ok", text: done });
        pushToast("ok", done);
      })
      .catch((cause: unknown) => {
        const text = cause instanceof Error ? cause.message : "Operazione non riuscita.";
        setNotice({ tone: "bad", text });
        pushToast("err", text);
      })
      .finally(() => {
        flight.current = false;
        setPending(false);
        setPicked(null);
      });
  };

  return (
    <section className="sa-page db-page">
      <header className="adl-head">
        <Link href="/admin/leghe" className="adl-back">‹ Leghe</Link>
        <h1 className="sa-title">{league.name}</h1>
        <p className="sa-muted sa-small">Admin {league.owner.name} · {format.toLocaleLowerCase("it")} · giornate {league.from}–{league.to}</p>
      </header>

      {league.sandbox ? (
        <p className="sa-muted">È la lega di prova del laboratorio: si gestisce dal <Link href="/admin/laboratorio">Collaudo</Link>.</p>
      ) : (
        <div className="db gd adl">
          <section className="sa-card db-panel gd-next" data-tone={advice.tone} aria-label="Come va la lega">
            <div>
              <strong>{advice.title}</strong>
              <p>{advice.text}</p>
            </div>
          </section>

          <ul className="db-tiles">
            <li><b>{league.teams.length}</b><small>Squadre</small></li>
            <li><b>{week ? filed : "—"}{week ? <span>/{league.teams.length}</span> : null}</b><small>{week ? `Formazioni G${week.number}` : "Formazioni"}</small></li>
            <li><b>{league.weeks.filter((item) => weekScored(item.status)).length}</b><small>Giornate calcolate</small></li>
          </ul>

          {notice ? <p className="gd-message" data-tone={notice.tone} role={notice.tone === "bad" ? "alert" : "status"}>{notice.text}</p> : null}

          <div className="gd-tabs" role="tablist" aria-label="Sezioni della lega">
            {TABS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => { setTab(item.id); setNotice(null); }}>{item.label}</button>
            ))}
          </div>

          {tab === "squadre" ? <Teams league={league} week={week} now={now} onPick={(item) => setPicked(item.id)} /> : null}
          {tab === "punteggi" ? <Scores league={league} stamp={stamp} /> : null}
          {tab === "gestione" ? <Management league={league} pending={pending} run={run} /> : null}

          {team ? <TeamSheet league={league} week={week} team={team} now={now} pending={pending} run={run} onClose={closeSheet} /> : null}
        </div>
      )}
    </section>
  );
}
