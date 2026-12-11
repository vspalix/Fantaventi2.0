"use client";

import { useState } from "react";
import { share, Skull } from "@/components/survivor/SurvivorBoard";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import type { Board, DigestTeam, TurnDigest } from "@/lib/survivor/board";

// La scheda Statistiche dei giochi a eliminazione (FantaSurvivor e Last Man Standing):
// una panoramica con i numeri che contano e le squadre messe in classifica in quattro modi.

const MIN_SAMPLE = 3;
const MIN_FIELD = 6;
const won = (outcome: DigestTeam["outcome"]) => outcome === "won" || outcome === "postponed";
const people = (count: number) => (count === 1 ? "percorso" : "percorsi");

export function SurvivorStats({ board }: { board: Board }) {
  const [view, setView] = useState<"panoramica" | "squadre">("panoramica");
  if (!board.round) return <section className="card stack"><h2>Statistiche</h2><p className="muted">Arrivano alla prima chiusura delle scelte.</p></section>;
  return (
    <div className="stack sv-stats">
      <div className="sv-switch" role="tablist" aria-label="Statistiche">
        <button type="button" role="tab" aria-selected={view === "panoramica"} onClick={() => setView("panoramica")}>Panoramica</button>
        <button type="button" role="tab" aria-selected={view === "squadre"} onClick={() => setView("squadre")}>Squadre</button>
      </div>
      {view === "panoramica" ? <Overview board={board} /> : <Teams board={board} />}
    </div>
  );
}

/* ------------------------------------------------------------------ Panoramica */

function Overview({ board }: { board: Board }) {
  const { insights } = board;
  const total = board.alive + board.out;
  const settled = insights.turns.filter((turn) => !turn.live);
  return (
    <>
      <div className="sv-tiles">
        <div data-kind="alive"><strong>{board.alive}</strong><small>in gioco</small><em>{share(board.alive, total)}% del totale</em></div>
        <div data-kind="out"><strong>{board.out}</strong><small>eliminati</small><em>{insights.rebought > 0 ? `${insights.rebought} ${insights.rebought === 1 ? "è rientrato" : "sono rientrati"}` : "nessun rientro"}</em></div>
      </div>
      <Sickle turns={insights.turns} />
      <Facts board={board} settled={settled} />
      <Edge board={board} />
      <Mine board={board} />
    </>
  );
}

/** Un turno dopo l'altro: quanti entrano in campo e quanti cadono. Si tocca una barra per il dettaglio. */
function Sickle({ turns }: { turns: TurnDigest[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  if (turns.length === 0) return null;
  const top = Math.max(1, ...turns.map((turn) => turn.passed + turn.waiting + turn.out));
  const active = turns.find((turn) => turn.turn === picked) ?? turns[turns.length - 1];
  const field = active.passed + active.waiting + active.out;
  return (
    <section className="card stack sv-sickle">
      <div className="sv-card-head">
        <h3>Turno dopo turno</h3>
        <small>altezza ≈ percorsi in gara · tocca una barra</small>
      </div>
      <div className="sv-bars" role="group" aria-label="Percorsi per turno">
        {turns.map((turn) => {
          const size = turn.passed + turn.waiting + turn.out;
          return (
            <button key={turn.turn} type="button" data-active={turn.turn === active.turn} aria-label={`Turno ${turn.turn}: ${turn.out} caduti su ${size}`} onClick={() => setPicked(turn.turn)}>
              <small>{turn.out > 0 ? `${share(turn.out, size)}%` : ""}</small>
              <span className="sv-bar" style={{ height: `${Math.max(24, Math.sqrt(size / top) * 100)}%` }}>
                {turn.out > 0 ? <i data-kind="out" style={{ flexGrow: turn.out }} /> : null}
                {turn.waiting > 0 ? <i data-kind="waiting" style={{ flexGrow: turn.waiting }} /> : null}
                {turn.passed > 0 ? <i data-kind="passed" style={{ flexGrow: turn.passed }} /> : null}
              </span>
              <b>{turn.turn}</b>
            </button>
          );
        })}
      </div>
      <div className="sv-detail">
        <p>
          <strong>Turno {active.turn}{active.matchday ? ` · Giornata ${active.matchday}` : ""}</strong>
          {active.live ? <span className="sv-live">In corso</span> : null}
        </p>
        <p className="muted">
          {field} in gara · <span data-kind="passed">{active.passed} passati</span>
          {active.waiting > 0 ? <> · <span data-kind="waiting">{active.waiting} in attesa</span></> : null}
          {" · "}<span data-kind="out">{active.out} {active.out === 1 ? "caduto" : "caduti"}</span>
        </p>
        <ul>
          {active.crowd ? <Line label="La più scelta" team={active.crowd} note={`${active.crowd.paths} ${people(active.crowd.paths)} · ${share(active.crowd.paths, field - active.noPick)}%`} verdict={active.crowd.outcome} /> : null}
          {active.killer ? <Line label="Ha fatto strage" team={active.killer} note={`${active.killer.paths} ${people(active.killer.paths)} fuori`} skull /> : null}
          {active.noPick > 0 ? <li><span>Senza scelta</span><b>{active.noPick} fuori</b></li> : null}
        </ul>
      </div>
    </section>
  );
}

function Line({ label, team, note, verdict, skull }: { label: string; team: DigestTeam; note: string; verdict?: DigestTeam["outcome"]; skull?: boolean }) {
  return (
    <li>
      <span>{label}</span>
      <b>
        <SurvivorBadge teamName={team.name} size={18} />
        {team.short}
        {skull ? <Skull className="sv-skull" /> : null}
      </b>
      <small>{note}{verdict === "lost" ? " · tradita" : verdict && won(verdict) ? " · ha tenuto" : ""}</small>
    </li>
  );
}

type Fact = { key: string; label: string; value: string; note: string; team?: DigestTeam | { name: string } };

/** Le curiosità: poche, ognuna con una cosa da ricordare. */
function Facts({ board, settled }: { board: Board; settled: TurnDigest[] }) {
  const facts: Fact[] = [];

  // Un turno con pochissimi percorsi non fa statistica: «100%» di 2 non dice niente.
  const sizeable = settled.filter((turn) => turn.passed + turn.out >= MIN_FIELD);
  const bloody = (sizeable.length > 0 ? sizeable : settled).filter((turn) => turn.passed + turn.out > 0)
    .map((turn) => ({ turn, rate: turn.out / (turn.passed + turn.out) }))
    .sort((left, right) => right.rate - left.rate || right.turn.out - left.turn.out)[0];
  if (bloody && bloody.turn.out > 0) {
    facts.push({ key: "bloody", label: "Il turno più nero", value: `Turno ${bloody.turn.turn}`, note: `cadde il ${Math.round(bloody.rate * 100)}% (${bloody.turn.out} percorsi)` });
  }

  const crowds = settled.filter((turn) => turn.crowd && turn.crowd.outcome !== "pending");
  if (crowds.length >= 2) {
    const right = crowds.filter((turn) => won(turn.crowd!.outcome)).length;
    facts.push({ key: "crowd", label: "Il gregge ha ragione?", value: `${right} su ${crowds.length}`, note: right === crowds.length ? "la più scelta non ha mai tradito" : "turni in cui la più scelta ha vinto" });
  }

  const deadly = [...board.favourites].sort((left, right) => right.out - left.out || right.picks - left.picks)[0];
  if (deadly && deadly.out > 0) {
    facts.push({ key: "deadly", label: "La più letale", value: deadly.short, note: `${deadly.out} ${people(deadly.out)} fuori su ${deadly.picks}`, team: deadly });
  }

  const sure = board.favourites
    .map((team) => ({ team, settled: team.picks - team.pending }))
    .filter((item) => item.settled >= MIN_SAMPLE)
    .map((item) => ({ ...item, rate: (item.settled - item.team.out) / item.settled }))
    .sort((left, right) => right.rate - left.rate || right.settled - left.settled)[0];
  if (sure) {
    facts.push({ key: "sure", label: "La più sicura", value: sure.team.short, note: `${Math.round(sure.rate * 100)}% di passaggi su ${sure.settled} scelte`, team: sure.team });
  }

  if (facts.length === 0) return null;
  return (
    <section className="sv-facts" aria-label="Curiosità">
      {facts.map((fact) => (
        <div key={fact.key} data-kind={fact.key}>
          <small>{fact.label}</small>
          <strong>{fact.team ? <SurvivorBadge teamName={fact.team.name} size={22} /> : null}{fact.value}</strong>
          <em>{fact.note}</em>
        </div>
      ))}
    </section>
  );
}

/** Il turno più recente: chi sta in bilico e chi ha rischiato da solo. */
function Edge({ board }: { board: Board }) {
  const { round } = board;
  if (!round) return null;
  const hanging = round.waiting > 0 ? round.teams.filter((team) => team.outcome === "pending").slice(0, 3) : [];
  const rare = board.insights.turns.find((turn) => turn.turn === round.turn)?.rarest;
  if (hanging.length === 0 && !rare) return null;
  return (
    <section className="card stack sv-edge">
      {hanging.length > 0 ? (
        <>
          <div className="sv-card-head"><h3>In bilico adesso</h3><span className="sv-live">Turno {round.turn}</span></div>
          <ul className="sv-risk">
            {hanging.map((team) => (
              <li key={team.id} data-standing={team.playing?.standing}>
                <SurvivorBadge teamName={team.name} size={22} />
                <span><strong>{team.name}</strong><small>{team.playing ? `${team.playing.halfTime ? "intervallo, " : ""}${team.playing.score}` : "non ancora giocata"}</small></span>
                <b>{share(team.paths, round.passed + round.waiting + round.out)}%<small>{team.paths} {people(team.paths)} in gioco</small></b>
              </li>
            ))}
          </ul>
          <small className="muted">Se perde o pareggia, quei percorsi cadono.</small>
        </>
      ) : null}
      {rare ? (
        <div className="sv-lone" data-outcome={rare.outcome}>
          <small>{rare.outcome === "lost" ? "Il rischio che non ha pagato" : rare.outcome === "pending" ? "Il più coraggioso del turno" : "Il colpo da maestro"}</small>
          <p>
            <SurvivorBadge teamName={rare.name} size={22} />
            <span>
              <strong>{rare.who.join(", ")}</strong>
              {" "}{rare.paths === 1 ? "è l'unico ad aver scelto" : "sono tra i pochi ad aver scelto"} <strong>{rare.name}</strong>
              {rare.outcome === "lost" ? " e è caduto." : rare.outcome === "pending" ? "." : " e ha passato."}
            </span>
          </p>
        </div>
      ) : null}
    </section>
  );
}

/** I percorsi di chi guarda: quanto margine gli resta rispetto agli altri. */
function Mine({ board }: { board: Board }) {
  const { mine, avgFree, clubCount } = board.insights;
  const alive = mine.filter((path) => path.alive);
  if (alive.length === 0) return null;
  return (
    <section className="card stack sv-mine">
      <div className="sv-card-head"><h3>I tuoi percorsi</h3>{avgFree !== null ? <small>media del torneo: {avgFree.toFixed(1).replace(".", ",")} libere</small> : null}</div>
      <ul>
        {alive.map((path) => {
          const verdict = avgFree === null ? "" : path.free > avgFree + 0.5 ? "più margine" : path.free < avgFree - 0.5 ? "meno margine" : "nella media";
          return (
            <li key={path.label}>
              <span><strong>{path.label}</strong><small>{verdict}</small></span>
              <span className="sv-meter" aria-hidden="true">
                <i style={{ width: `${(path.free / clubCount) * 100}%` }} />
                {avgFree !== null ? <u style={{ left: `${(avgFree / clubCount) * 100}%` }} /> : null}
              </span>
              <b>{path.free}<small>/{clubCount}</small></b>
            </li>
          );
        })}
      </ul>
      <small className="muted">Squadre che puoi ancora scegliere. Il segno chiaro è la media del torneo.</small>
    </section>
  );
}

/* ---------------------------------------------------------------------- Squadre */

type Sort = "bruciate" | "scelte" | "letali" | "sicure";
const SORTS: { id: Sort; label: string }[] = [
  { id: "bruciate", label: "Bruciate" },
  { id: "scelte", label: "Scelte" },
  { id: "letali", label: "Letali" },
  { id: "sicure", label: "Sicure" },
];

function Teams({ board }: { board: Board }) {
  const [sort, setSort] = useState<Sort>("bruciate");
  const { paths, teams } = board.usage;
  const favourites = new Map(board.favourites.map((team) => [team.id, team]));
  const rows = teams.map((team) => {
    const fav = favourites.get(team.id);
    const picks = fav?.picks ?? 0;
    const settled = picks - (fav?.pending ?? 0);
    const out = fav?.out ?? 0;
    return {
      id: team.id,
      name: team.name,
      burned: share(team.used, paths),
      picks,
      out,
      settled,
      safe: settled >= MIN_SAMPLE ? Math.round(((settled - out) / settled) * 100) : null,
    };
  });
  const mostPicks = Math.max(1, ...rows.map((row) => row.picks));
  const mostOut = Math.max(1, ...rows.map((row) => row.out));
  const sorted = [...rows].sort((left, right) => {
    if (sort === "scelte") return right.picks - left.picks || left.name.localeCompare(right.name, "it");
    if (sort === "letali") return right.out - left.out || right.picks - left.picks || left.name.localeCompare(right.name, "it");
    if (sort === "sicure") return (right.safe ?? -1) - (left.safe ?? -1) || right.settled - left.settled || left.name.localeCompare(right.name, "it");
    return right.burned - left.burned || left.name.localeCompare(right.name, "it");
  }).filter((row) => sort === "bruciate" || (sort === "sicure" ? row.safe !== null : row[sort === "scelte" ? "picks" : "out"] > 0));

  const intro = {
    bruciate: paths === 0 ? "Nessun percorso ancora in gioco." : `Tra i ${paths} percorsi ancora in gioco: quanti hanno già usato la squadra e quanti possono ancora sceglierla.`,
    scelte: "Scelte fatte da tutti in tutti i turni chiusi.",
    letali: "Quante scelte sono costate l'eliminazione.",
    sicure: `Quanto spesso chi l'ha scelta è passato. Solo squadre con almeno ${MIN_SAMPLE} scelte decise.`,
  }[sort];

  return (
    <section className="card stack">
      <div className="sv-strip" role="tablist" aria-label="Ordina le squadre">
        {SORTS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={sort === item.id} className="chip" data-active={sort === item.id} onClick={() => setSort(item.id)}>{item.label}</button>
        ))}
      </div>
      <p className="muted">{intro}</p>
      {sort === "bruciate" ? (
        <div className="sv-stat-head" aria-hidden="true"><span>Squadra</span><span>Bruciata</span><span>Libera</span></div>
      ) : null}
      {sorted.length === 0 ? <p className="muted">Ancora niente da mostrare.</p> : (
        <ul className="sv-stat" data-sort={sort}>
          {sorted.map((row) => {
            const fill = sort === "bruciate" ? row.burned : sort === "scelte" ? (row.picks / mostPicks) * 100 : sort === "letali" ? (row.out / mostOut) * 100 : row.safe ?? 0;
            return (
              <li key={row.id}>
                <SurvivorBadge teamName={row.name} size={20} />
                <strong>{row.name}</strong>
                <span className="sv-meter" aria-hidden="true"><i data-tone={sort === "letali" ? "danger" : undefined} style={{ width: `${fill}%` }} /></span>
                {sort === "bruciate" ? <><b data-hot={row.burned >= 50}>{row.burned}%</b><em>{100 - row.burned}%</em></> : null}
                {sort === "scelte" ? <><b>{row.picks}</b><em>{row.out > 0 ? <><Skull className="sv-skull" />{row.out}</> : null}</em></> : null}
                {sort === "letali" ? <><b data-hot="true">{row.out}</b><em>{row.picks > 0 ? `su ${row.picks}` : ""}</em></> : null}
                {sort === "sicure" ? <><b>{row.safe}%</b><em>{row.settled - row.out}/{row.settled}</em></> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
