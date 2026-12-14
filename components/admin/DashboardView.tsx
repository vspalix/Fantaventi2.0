import Link from "next/link";
import type { ReactNode } from "react";
import { ADMIN_GAME_PAGES, ADMIN_LINKS } from "@/lib/admin-area";
import { dashboardWhen, type DashboardProblem } from "@/lib/admin-dashboard";
import { weekStatusLabel } from "@/lib/admin-matchday";
import { GAME_NAMES, type GameId } from "@/lib/games";
import type { DashboardData } from "@/lib/server/admin-dashboard";

// I riquadri della Dashboard e dei riepiloghi dei giochi.

const LEAGUES_SHOWN = 5;

const READ_OUTCOME: Record<string, string> = {
  ok: "riuscita",
  not_ready: "voti non ancora pronti",
  pending: "in corso",
  error: "non riuscita",
};

/** Un riquadro del pannello: titolo a sinistra, collegamento alla sezione a destra. */
export function Panel({ title, extra, link, children }: { title: string; extra?: ReactNode; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section className="sa-card db-panel" aria-label={title}>
      <header>
        <h2 className="sa-cap">{title}</h2>
        {extra}
        {link ? <Link href={link.href}>{link.label} <span aria-hidden="true">›</span></Link> : null}
      </header>
      {children}
    </section>
  );
}

export function Tiles({ items }: { items: { value: number; total?: number; label: string }[] }) {
  return (
    <ul className="db-tiles">
      {items.map((item) => (
        <li key={item.label}>
          <b>{item.value}{item.total === undefined ? null : <span>/{item.total}</span>}</b>
          <small>{item.label}</small>
        </li>
      ))}
    </ul>
  );
}

/** Le cose da fare: con `game` ogni riga dice di che gioco è. */
export function Todos({ todos }: { todos: (DashboardProblem & { game?: GameId })[] }) {
  if (todos.length === 0) {
    return (
      <section className="sa-card db-panel db-calm" aria-label="Cose da fare">
        <span className="db-check" aria-hidden="true">✓</span>
        <strong>Tutto a posto</strong>
        <span className="sa-muted">Niente da fare</span>
      </section>
    );
  }
  return (
    <section className="sa-card db-panel db-alerts" aria-label="Cose da fare">
      <header><h2 className="sa-cap">Da fare · {todos.length}</h2></header>
      <ul>
        {todos.map((todo) => (
          <li key={`${todo.game ?? ""}-${todo.id}`}>
            <Link href={todo.href} data-tone={todo.tone}>
              <span className="sa-dot" aria-hidden="true" />
              <span className="sa-grow">
                <strong>{todo.title}</strong>
                <small>{todo.game ? `${GAME_NAMES[todo.game]} · ` : ""}{todo.detail}</small>
              </span>
              <span className="sa-chevron" aria-hidden="true">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** I quattro giochi, uno per riga: a che punto è e se gli utenti lo vedono. */
export function GameList({ games, hidden }: { games: { game: GameId; status: string }[]; hidden: readonly GameId[] }) {
  return (
    <div className="sa-menu">
      <section className="sa-menu-group">
        <ul>
          {games.map((item) => (
            <li key={item.game}>
              <Link href={ADMIN_GAME_PAGES[item.game]}>
                <span className="sa-grow">
                  <strong>{GAME_NAMES[item.game]}</strong>
                  <small>{item.status} · {hidden.includes(item.game) ? "nascosto agli utenti" : "visibile"}</small>
                </span>
                <span className="sa-chevron" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Matchday({ week }: { week: DashboardData["week"] }) {
  if (!week) {
    return (
      <Panel title="Giornata">
        <p className="sa-muted">Nessuna giornata in calendario.</p>
      </Panel>
    );
  }
  const status = weekStatusLabel(week.status, week.locked);
  return (
    <Panel
      title={`Giornata ${week.number}`}
      extra={<span className="sa-chip sa-chip-league">{status}</span>}
      link={{ href: ADMIN_LINKS.matchday.href, label: "Apri" }}
    >
      <Tiles
        items={[
          { value: week.lineups.filed, total: week.lineups.teams, label: "Formazioni" },
          { value: week.matches.played, total: week.matches.total, label: "Partite giocate" },
          { value: week.matches.live, label: "In corso ora" },
        ]}
      />
      <dl className="db-facts">
        <div>
          <dt>{week.locked ? "Formazioni chiuse" : "Chiusura formazioni"}</dt>
          <dd>{dashboardWhen(week.deadlineAt)}</dd>
        </div>
        <div>
          <dt>Ultima lettura voti</dt>
          <dd>{week.lastVoteRead ? `${dashboardWhen(week.lastVoteRead.at)} · ${READ_OUTCOME[week.lastVoteRead.outcome] ?? week.lastVoteRead.outcome}` : "Non ancora"}</dd>
        </div>
      </dl>
    </Panel>
  );
}

export function Leagues({ leagues, week }: { leagues: DashboardData["leagues"]; week: DashboardData["week"] }) {
  const missing = (league: DashboardData["leagues"]["rows"][number]) => league.teams - league.filed;
  const shown = [...leagues.rows]
    .sort((left, right) => missing(right) - missing(left) || right.teams - left.teams || left.name.localeCompare(right.name, "it"))
    .slice(0, LEAGUES_SHOWN);
  const hidden = leagues.rows.length - shown.length;
  const teams = (count: number) => `${count} ${count === 1 ? "squadra" : "squadre"}`;
  return (
    <Panel
      title={`Leghe · ${leagues.rows.length}`}
      extra={<span className="sa-muted db-sub">{teams(leagues.teams)}</span>}
      link={{ href: ADMIN_LINKS.leagues.href, label: "Tutte" }}
    >
      {shown.length > 0 ? (
        <dl className="db-facts">
          {shown.map((league) => (
            <div key={league.id}>
              <dt className="db-name"><Link className="db-league" href={`${ADMIN_LINKS.leagues.href}/${league.id}`}>{league.name}</Link></dt>
              <dd>
                {!week || league.teams === 0
                  ? teams(league.teams)
                  : missing(league) === 0
                    ? <span className="sa-ok">Tutte consegnate</span>
                    : <span className="sa-warn">{missing(league)} {missing(league) === 1 ? "manca" : "mancano"}</span>}
              </dd>
            </div>
          ))}
        </dl>
      ) : <p className="sa-muted">Nessuna lega in questa stagione.</p>}
      {hidden > 0 || leagues.test > 0 ? (
        <p className="db-note">
          {[hidden > 0 ? `Altre ${hidden} in «Leghe»` : "", leagues.test > 0 ? `Escluse ${leagues.test} di prova` : ""].filter(Boolean).join(" · ")}.
        </p>
      ) : null}
    </Panel>
  );
}
