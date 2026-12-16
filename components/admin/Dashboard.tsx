"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Leagues, Matchday, Tiles, Todos } from "@/components/admin/DashboardView";
import { ADMIN_GAME_PAGES, ADMIN_LINKS, ADMIN_USERS } from "@/lib/admin-area";
import { PLAYING_DAYS, signupBars, type DashboardProblem, type SignupSeries, type SignupStep } from "@/lib/admin-dashboard";
import type { GameSummary } from "@/lib/admin-games";
import { GAME_IDS, GAME_NAMES, GAME_SHORT_NAMES, type GameId } from "@/lib/games";
import type { DashboardData } from "@/lib/server/admin-dashboard";
import type { PeopleData } from "@/lib/server/admin-people";

export type DashboardFilter = GameId | "all";

/** Nomi corti per i filtri: sul telefono stanno su una riga o due. */
type Props = {
  data: DashboardData;
  games: GameSummary[];
  /** null = le persone non si sono lette. */
  overview: PeopleData | null;
  hidden: GameId[];
  /** Avvisi che non sono di un gioco solo, da vedere in «Tutti». */
  general: DashboardProblem[];
  initial: DashboardFilter;
};

/** Iscritti, nuovi della settimana e andamento: il riquadro grande in alto. */
function Hero({ label, total, fresh, signups, link }: { label: string; total: number; fresh: number; signups: SignupSeries; link: { href: string; label: string } }) {
  const [step, setStep] = useState<SignupStep>("day");
  const bars = signupBars(signups, step);
  const top = Math.max(1, ...bars.map((bar) => bar.count));
  // Si apre sugli ultimi giorni: il passato si raggiunge scorrendo.
  const chart = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (chart.current) chart.current.scrollLeft = chart.current.scrollWidth;
  }, [step, signups.since]);
  return (
    <section className="sa-card dh-hero" aria-label={label}>
      <header>
        <span className="sa-cap">{label}</span>
        <Link href={link.href}>{link.label} <span aria-hidden="true">›</span></Link>
      </header>
      <div className="dh-figure">
        <b>{total}</b>
        <span data-up={fresh > 0}>{fresh > 0 ? `+${fresh} in 7 giorni` : "Nessun nuovo in 7 giorni"}</span>
      </div>
      <ol className="dh-chart" ref={chart} aria-label="Nuovi iscritti">
        {bars.map((bar, index) => {
          const name = step === "week" ? `Settimana dal ${bar.label}` : bar.label;
          return (
            <li key={bar.key} data-now={index === bars.length - 1} title={`${name}: ${bar.count}`} aria-label={`${name}: ${bar.count}`}>
              <small aria-hidden="true">{bar.count > 0 ? bar.count : ""}</small>
              <span style={{ height: `${Math.round((bar.count / top) * 52) + 4}px` }} />
              <em aria-hidden="true">{bar.label}</em>
            </li>
          );
        })}
      </ol>
      <footer>
        <small>Nuovi iscritti</small>
        <div className="dh-steps" role="group" aria-label="Raggruppa il grafico">
          {([["day", "Giorni"], ["week", "Settimane"], ["month", "Mesi"]] as const).map(([id, text]) => (
            <button key={id} type="button" aria-pressed={step === id} onClick={() => setStep(id)}>{text}</button>
          ))}
        </div>
      </footer>
    </section>
  );
}

export function Dashboard({ data, games, overview, hidden, general, initial }: Props) {
  const [filter, setFilter] = useState<DashboardFilter>(initial);

  function choose(next: DashboardFilter) {
    setFilter(next);
    window.history.replaceState(null, "", next === "all" ? window.location.pathname : `?gioco=${next}`);
  }

  const fantaStatus = data.week ? `Giornata ${data.week.number}` : "Nessuna giornata";
  const statusOf = (game: GameId) => (game === "fantaventi" ? fantaStatus : games.find((item) => item.game === game)?.status ?? "");
  const todosOf = (game: GameId): (DashboardProblem & { game: GameId })[] => (
    game === "fantaventi" ? data.problems : games.find((item) => item.game === game)?.todos ?? []
  ).map((todo) => ({ ...todo, game }));
  const peopleOf = (game: GameId) => overview?.games.find((item) => item.game === game);
  const urgentFirst = (left: DashboardProblem, right: DashboardProblem) => Number(left.tone === "warn") - Number(right.tone === "warn");

  const chips = (
    <div className="dh-chips" role="group" aria-label="Quale gioco">
      {(["all", ...GAME_IDS] as const).map((id) => (
        <button key={id} type="button" aria-pressed={filter === id} onClick={() => choose(id)}>{id === "all" ? "Tutti" : GAME_SHORT_NAMES[id]}</button>
      ))}
    </div>
  );

  if (filter === "all") {
    // Gli avvisi di giornata sono di FantaVenti; quelli generali (manutenzione, dati non letti) di nessuno.
    const todos = [...general, ...GAME_IDS.flatMap(todosOf)].sort(urgentFirst);
    const people = overview?.people;
    return (
      <div className="db dh">
        {chips}
        <Todos todos={todos} />
        {people ? (
          <>
            <Hero label="Iscritti all'app" total={people.users} fresh={people.newThisWeek} signups={people.signups} link={ADMIN_USERS} />
            <Tiles items={[
              { value: people.playing, total: people.users, label: `Attivi (${PLAYING_DAYS} gg)` },
              { value: people.withPush, total: people.users, label: "Notifiche attive" },
              { value: people.withoutGame, label: "In nessun gioco" },
            ]} />
          </>
        ) : <p className="sa-muted">I numeri sulle persone non si sono caricati. Ricarica tra poco.</p>}
        <div className="dh-games">
          {GAME_IDS.map((game) => {
            const mine = peopleOf(game);
            const counted = mine && mine.joined !== null ? mine : null;
            const joined = counted?.joined ?? null;
            const share = joined ? Math.round(((counted?.active ?? 0) / joined) * 100) : 0;
            const open = todosOf(game).length;
            return (
              <button key={game} type="button" className="sa-card dh-game" data-hidden={hidden.includes(game)} onClick={() => choose(game)}>
                <span className="dh-game-head">
                  <strong>{GAME_NAMES[game]}</strong>
                  {open > 0 ? <i aria-label={`${open} da fare`}>{open}</i> : null}
                </span>
                <small>{statusOf(game)}{hidden.includes(game) ? " · nascosto" : ""}</small>
                <b>{joined ?? "–"}</b>
                <small>{joined === 1 ? "iscritto" : "iscritti"}</small>
                <span className="dh-bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
                <small>{joined === null ? "Dati non disponibili" : `${counted?.active ?? 0} ${(counted?.active ?? 0) === 1 ? "attivo" : "attivi"}`}</small>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const summary = games.find((item) => item.game === filter);
  const mine = peopleOf(filter);
  const todos = [...general.filter((item) => item.id === "maintenance"), ...todosOf(filter)].sort(urgentFirst);
  return (
    <div className="db dh">
      {chips}
      <div className="dh-state">
        <span>
          <strong>{statusOf(filter)}</strong>
          <small>{hidden.includes(filter) ? "Nascosto agli utenti" : "Visibile agli utenti"}</small>
        </span>
        <Link className="sa-btn sa-btn-gold" href={ADMIN_GAME_PAGES[filter]}>Gestisci</Link>
      </div>
      <Todos todos={todos} />
      {mine && mine.joined !== null ? (
        <>
          <Hero
            label={`Iscritti a ${GAME_NAMES[filter]}`}
            total={mine.joined}
            fresh={mine.newThisWeek}
            signups={mine.signups}
            link={filter === "fantaventi" ? ADMIN_LINKS.leagues : { href: `${ADMIN_GAME_PAGES[filter]}?scheda=iscritti`, label: "Iscritti" }}
          />
          <Tiles items={[
            { value: mine.active, total: mine.joined, label: `Attivi (${PLAYING_DAYS} gg)` },
            ...(summary?.tiles.filter((tile) => tile.label !== "Iscritti") ?? []),
          ]} />
        </>
      ) : <p className="sa-muted">I numeri di questo gioco non si sono caricati. Ricarica tra poco.</p>}
      {filter === "fantaventi" ? (
        <div className="db-grid">
          <Matchday week={data.week} />
          <Leagues leagues={data.leagues} week={data.week} />
        </div>
      ) : null}
    </div>
  );
}
