"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { MatchDays } from "@/components/serie-a/MatchDays";
import { ClubChips, Heart, NO_PICK, RoundTitle, Skull, standingText, teamNote, TurnBar } from "@/components/survivor/SurvivorBoard";
import { SurvivorBadge } from "@/components/survivor/SurvivorBadge";
import type { Translate } from "@/lib/i18n/language";
import { pathShort } from "@/lib/survivor/labels";
import { requestErrorText } from "@/lib/request-error";
import { pushToast } from "@/lib/toast";
import type { Board, BoardEntry, BoardTeam, PathHistory, RowState } from "@/lib/survivor/board";
import type { PlayerView } from "@/lib/survivor/views";

// Le sezioni sotto la Home: Giornate, Statistiche e il campionato.

const PAGE = 60;
const entryState = (state: RowState, t: Translate) => ({ passed: t("passa", "through"), out: t("fuori", "out"), waiting: t("in attesa", "waiting") })[state];

export async function fetchBoard(tournamentId: string, turn: number | null) {
  const response = await fetch(`/api/survivor?tabellone=1&torneo=${encodeURIComponent(tournamentId)}${turn ? `&turno=${turn}` : ""}`);
  const data = await response.json() as { board?: Board; error?: string };
  if (!response.ok || !data.board) throw new Error(data.error || "Non riesco a leggere il turno.");
  return data.board;
}

/** Chi ha scelto quale squadra, turno per turno: prima le squadre, al tocco le persone. */
export function SurvivorTurns({ tournamentId, latest, onBack }: {
  tournamentId: string;
  /** Il tabellone del turno più recente, tenuto aggiornato dalla Home. */
  latest: Board;
  onBack: () => void;
}) {
  const { language, t } = useLanguage();
  const [turn, setTurn] = useState<number | null>(null);
  const [older, setOlder] = useState<Board | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [openTeam, setOpenTeam] = useState("");
  const current = latest.round?.turn ?? null;
  const wanted = turn ?? current;

  useEffect(() => {
    if (wanted === null || wanted === current) return;
    let gone = false;
    fetchBoard(tournamentId, wanted)
      .then((board) => { if (!gone) setOlder(board); })
      .catch((error: unknown) => {
        if (!gone) pushToast("err", requestErrorText(error, language));
      });
    return () => { gone = true; };
  }, [tournamentId, wanted, current, language]);

  const board = wanted === current ? latest : older?.round?.turn === wanted ? older : null;
  const round = board?.round ?? null;

  if (!latest.round) {
    return (
      <div className="stack">
        <BackButton label={t("Indietro", "Back")} onClick={onBack} />
        <p className="muted">{t("Le scelte degli altri si vedono dopo la chiusura.", "Other players' picks are shown after picks close.")}</p>
      </div>
    );
  }

  const show = (clubId: string) => {
    setOpenTeam(clubId);
    setLimit(PAGE);
    window.scrollTo(0, 0);
  };
  const searching = query.trim() !== "";
  const chosen = round?.teams.find((team) => team.id === openTeam) ?? null;
  const entries = round?.entries ?? [];
  const shown = openTeam
    ? entries.filter((entry) => (entry.clubId ?? NO_PICK) === openTeam)
    : entries.filter((entry) => entry.name.toLowerCase().includes(query.trim().toLowerCase()));
  const list = (
    <>
      <Rows entries={shown.slice(0, limit)} teams={round?.teams ?? []} tournamentId={tournamentId} plain={Boolean(openTeam)} />
      {shown.length > limit ? <button type="button" className="ghost" onClick={() => setLimit(limit + PAGE)}>{t("Mostra altri", "Show more")} ({shown.length - limit})</button> : null}
    </>
  );

  return (
    <section className="card stack sv-turn">
      {openTeam ? <BackButton label={t("Tutte le squadre", "All teams")} onClick={() => show("")} /> : <BackButton label={t("Indietro", "Back")} onClick={onBack} />}
      {!openTeam && latest.rounds.length > 1 ? (
        <div className="sv-strip" aria-label={t("Turni", "Rounds")}>
          {latest.rounds.map((item) => (
            <button key={item.turn} type="button" className="chip" data-active={item.turn === wanted} onClick={() => { setTurn(item.turn); setLimit(PAGE); }}>
              {t("Turno", "Round")} {item.turn}
            </button>
          ))}
        </div>
      ) : null}
      {!round ? <p className="muted">{t("Leggo il turno…", "Loading the round…")}</p> : openTeam ? (
        <>
          <div className="sv-club-head">
            {chosen ? <SurvivorBadge teamName={chosen.name} size={40} /> : <Skull className="sv-skull" />}
            <div>
              <h2>{chosen?.name ?? t("Senza scelta", "No pick")}</h2>
              <p>{chosen ? teamNote(chosen, t) : t("eliminati", "out")} · {shown.length} {shown.length === 1 ? t("giocatore", "player") : t("giocatori", "players")}</p>
            </div>
          </div>
          {list}
        </>
      ) : (
        <>
          <RoundTitle round={round} />
          <TurnBar round={round} />
          <input type="search" className="sv-search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder={t("Cerca un nome", "Search for a name")} aria-label={t("Cerca un nome", "Search for a name")} />
          {searching ? (
            shown.length === 0 ? <p className="muted">{t("Nessuno con questo nome.", "Nobody with this name.")}</p> : list
          ) : round.teams.length > 0 || round.noPick > 0 ? (
            <ClubChips teams={round.teams} noPick={round.noPick} onTeam={show} />
          ) : <p className="muted">{t("Nessuno ha scelto in questo turno.", "Nobody picked in this round.")}</p>}
        </>
      )}
    </section>
  );
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="sv-back" onClick={onClick}><span aria-hidden="true">‹</span> {label}</button>;
}

/** Un percorso: le scelte fatte turno dopo turno, lette al momento del tocco. */
export function PathSteps({ tournamentId, pathId }: { tournamentId: string; pathId: string }) {
  const { t } = useLanguage();
  const [history, setHistory] = useState<PathHistory | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    const load = (first: boolean) => fetch(`/api/survivor?torneo=${encodeURIComponent(tournamentId)}&percorso=${encodeURIComponent(pathId)}`)
      .then(async (response) => {
        const data = await response.json() as { history?: PathHistory };
        if (!response.ok || !data.history) throw new Error("no");
        if (!gone) { setHistory(data.history); setFailed(false); }
      })
      .catch(() => { if (first && !gone) setFailed(true); });
    void load(true);
    // Con il turno in corso il cammino si rilegge ogni 30 secondi, come il resto della scheda.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(false); }, 30000);
    return () => { gone = true; window.clearInterval(timer); };
  }, [tournamentId, pathId]);
  if (failed) return <p className="muted">{t("Non riesco a leggere il percorso.", "We can't load this entry.")}</p>;
  if (!history) return <p className="muted">{t("Leggo il percorso…", "Loading the entry…")}</p>;
  if (history.steps.length === 0) return <p className="muted">{t("Nessuna scelta visibile per ora.", "No picks to show yet.")}</p>;
  return (
    <ol className="sv-path">
      {history.steps.map((step) => (
        <li key={step.turn} data-state={step.state}>
          <small>{t("Turno", "Round")} {step.turn}{step.matchday ? ` · ${t("G", "MD")}${step.matchday}` : ""}{step.state === "waiting" ? t(" · in corso", " · live") : ""}</small>
          <span className="sv-what">
            {step.clubId ? <><SurvivorBadge teamName={step.name} size={18} /><b>{step.short}</b></> : <b>{t("nessuna", "none")}</b>}
            {step.standing ? <small>{standingText(step.standing, t)}</small> : null}
            {step.state === "out" || step.standing === "level" || step.standing === "behind" ? <Skull className="sv-skull" /> : step.state === "passed" || step.standing === "ahead" ? <Heart className="sv-heart" /> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Rows({ entries, teams, tournamentId, plain = false }: {
  entries: BoardEntry[];
  teams: BoardTeam[];
  tournamentId: string;
  /** Dentro una squadra bastano i nomi: squadra e risultato sono scritti sopra. */
  plain?: boolean;
}) {
  const { t } = useLanguage();
  const clubs = new Map(teams.map((team) => [team.id, team]));
  const [openPath, setOpenPath] = useState("");
  return (
    <ul className="sv-rows">
      {entries.map((entry) => {
        const club = entry.clubId ? clubs.get(entry.clubId) : undefined;
        const open = openPath === entry.id;
        return (
          <li key={entry.id} data-state={entry.state} data-mine={entry.mine} data-open={open}>
            <button type="button" className="sv-rowbtn" aria-expanded={open} onClick={() => setOpenPath(open ? "" : entry.id)}>
              <span className="sv-who">
                <strong>{entry.name}{entry.mine ? t(" (tu)", " (you)") : ""}</strong>
                {entry.label === "Percorso 1" ? null : <small>{pathShort(entry.label, t)}</small>}
              </span>
              {plain ? null : <span className="sv-what">
                {club ? <><SurvivorBadge teamName={club.name} size={18} /><b>{club.short}</b></> : <b>{t("nessuna", "none")}</b>}
                <small>{entry.state === "out" ? <Skull className="sv-skull" /> : entry.state === "passed" || entry.standing === "ahead" ? <Heart className="sv-heart" /> : null}{entry.standing ? standingText(entry.standing, t) : entryState(entry.state, t)}</small>
              </span>}
            </button>
            {open ? <div className="sv-pathbox"><PathSteps tournamentId={tournamentId} pathId={entry.id} /></div> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Le partite di campionato del torneo, giornata per giornata. */
export function SurvivorSerieA({ calendar, current, latest }: {
  calendar: PlayerView["calendar"];
  current: number | null;
  latest: Board;
}) {
  const { t } = useLanguage();
  const [turn, setTurn] = useState(current ?? calendar[calendar.length - 1]?.turn ?? 0);
  const index = calendar.findIndex((item) => item.turn === turn);
  const item = calendar[index];
  if (!item) return <p className="muted">{t("Il calendario non è ancora pronto.", "The fixtures aren't ready yet.")}</p>;
  // Il turno in diretta ha i risultati riletti più di recente.
  const matches = latest.round?.turn === item.turn ? latest.round.matches : item.matches;
  return (
    <div className="stack">
      <div className="sv-days">
        <button type="button" className="ghost" aria-label={t("Giornata precedente", "Previous matchday")} disabled={index <= 0} onClick={() => setTurn(calendar[index - 1].turn)}>‹</button>
        <select value={turn} onChange={(event) => setTurn(Number(event.target.value))} aria-label={t("Giornata", "Matchday")}>
          {calendar.map((one) => <option key={one.turn} value={one.turn}>{one.matchday ? `${t("Giornata", "Matchday")} ${one.matchday}` : `${t("Turno", "Round")} ${one.turn}`}</option>)}
        </select>
        <button type="button" className="ghost" aria-label={t("Giornata successiva", "Next matchday")} disabled={index >= calendar.length - 1} onClick={() => setTurn(calendar[index + 1].turn)}>›</button>
      </div>
      <div className="cs sv-calendar">
        <MatchDays badge={SurvivorBadge} matches={matches} />
      </div>
    </div>
  );
}
