"use client";

import { useEffect, useState } from "react";
import { WheelPicker } from "@/components/lineups/WheelPicker";
import { weekScored, type LeagueAction, type LeagueWeek, type LineupDraft, type LineupPick } from "@/lib/admin-leagues";
import { countRoles, formationIssue, inferFormation, lineupSaveIssue } from "@/lib/formations";

const ROLE = { GK: "P", DEF: "D", MID: "C", FWD: "A" } as const;
const ROLE_ORDER = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;

const SOURCE: Record<LineupDraft["source"], (matchday: number | null) => string> = {
  saved: () => "Parti da quella già salvata per questa giornata.",
  office: () => "Parti da quella d'ufficio.",
  previous: (matchday) => `Parti da quella della giornata ${matchday}, sulla rosa di oggi.`,
  auto: () => "Non ce n'è una precedente: questa è una proposta.",
};

type Loaded = { weekId: string; draft: LineupDraft | null; error: string | null };

/** La formazione di una squadra, composta dall'admin: stesse regole di quando salva il giocatore. */
export function LineupEditor({ leagueId, leagueName, team, weeks, pending, run }: {
  leagueId: string;
  leagueName: string;
  team: { id: string; name: string };
  /** Le giornate in cui si può intervenire, dalla più recente. */
  weeks: LeagueWeek[];
  pending: boolean;
  run: (question: string, action: LeagueAction, done: string) => void;
}) {
  const [weekId, setWeekId] = useState(weeks[0].id);
  const index = Math.max(0, weeks.findIndex((week) => week.id === weekId));
  const week = weeks[index];
  const [loaded, setLoaded] = useState<Loaded>({ weekId: "", draft: null, error: null });
  const [pick, setPick] = useState<LineupPick | null>(null);
  const [swapping, setSwapping] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPick(null);
    void fetch(`/api/admin/leagues/${leagueId}/lineup?teamId=${encodeURIComponent(team.id)}&gameweekId=${encodeURIComponent(week.id)}`)
      .then(async (response) => {
        const body = (await response.json()) as LineupDraft & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Formazione non disponibile.");
        return body;
      })
      .then((draft) => {
        if (cancelled) return;
        setLoaded({ weekId: week.id, draft, error: null });
        setPick(draft.pick);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setLoaded({ weekId: week.id, draft: null, error: cause instanceof Error ? cause.message : "Formazione non disponibile." });
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, team.id, week.id]);

  const draft = loaded.weekId === week.id ? loaded.draft : null;
  const error = loaded.weekId === week.id ? loaded.error : null;
  const roster = draft?.roster ?? [];
  const byId = new Map(roster.map((player) => [player.id, player]));
  const starters = pick ? [...pick.playerIds].sort((left, right) => ROLE_ORDER[byId.get(left)?.role ?? "MID"] - ROLE_ORDER[byId.get(right)?.role ?? "MID"]) : [];
  const issue = pick ? lineupSaveIssue(roster, pick) : null;

  /** I panchinari che possono prendere il posto di un titolare restando in un modulo ammesso. */
  const candidates = (leaving: string) => (pick?.benchIds ?? []).filter((entering) => (
    formationIssue(roster, pick!.playerIds.map((id) => (id === leaving ? entering : id))) === null
  ));

  function swap(leaving: string, entering: string) {
    if (!pick) return;
    const inPlaceOf = (id: string | null) => (id === leaving ? entering : id);
    setPick({
      playerIds: pick.playerIds.map((id) => (id === leaving ? entering : id)),
      benchIds: pick.benchIds.map((id) => (id === entering ? leaving : id)),
      captainId: inPlaceOf(pick.captainId),
      viceId: inPlaceOf(pick.viceId),
    });
    setSwapping(null);
  }

  /** Dando la fascia a chi ha l'altra, le due si scambiano. */
  function arm(kind: "captainId" | "viceId", playerId: string) {
    if (!pick) return;
    const other = kind === "captainId" ? "viceId" : "captainId";
    setPick({ ...pick, [kind]: playerId, [other]: pick[other] === playerId ? pick[kind] : pick[other] });
  }

  function raise(position: number) {
    if (!pick || position === 0) return;
    const benchIds = [...pick.benchIds];
    [benchIds[position - 1], benchIds[position]] = [benchIds[position], benchIds[position - 1]];
    setPick({ ...pick, benchIds });
  }

  function save() {
    if (!pick || !draft) return;
    const replaces = draft.source === "saved" || draft.source === "office" ? " Sostituisce quella che c'è." : "";
    const rescore = weekScored(week.status) ? " I punteggi della squadra per questa giornata vengono ricalcolati." : "";
    run(
      `Salvare questa formazione per «${team.name}», giornata ${week.number}, in «${leagueName}»?${replaces} Vale come consegnata.${rescore}`,
      { type: "lineup", fantasyTeamId: team.id, gameweekId: week.id, ...pick, playerIds: starters },
      `Formazione di «${team.name}» salvata.`,
    );
  }

  const person = (id: string) => {
    const player = byId.get(id);
    return (
      <span className="gd-teams">
        <strong>{player?.name ?? "Calciatore"}</strong>
        <small>{player?.club ?? ""}</small>
      </span>
    );
  };
  const chip = (id: string) => {
    const role = byId.get(id)?.role ?? "MID";
    return <span className="role-chip" data-role={role}>{ROLE[role]}</span>;
  };

  return (
    <>
      {weeks.length > 1 ? (
        <div className="gd-week">
          <button type="button" aria-label="Giornata precedente" disabled={index >= weeks.length - 1} onClick={() => setWeekId(weeks[index + 1].id)}>‹</button>
          <span className="adl-week"><strong>Giornata {week.number}</strong></span>
          <button type="button" aria-label="Giornata successiva" disabled={index <= 0} onClick={() => setWeekId(weeks[index - 1].id)}>›</button>
        </div>
      ) : null}
      {error ? <p className="gd-message" data-tone="bad" role="alert">{error}</p> : null}
      {!draft && !error ? <div className="sa-skeleton" role="status" aria-label="Caricamento" /> : null}
      {draft && pick ? (
        <>
          <p className="sa-muted">{SOURCE[draft.source](draft.sourceMatchday)}</p>
          <h3 className="sa-cap">Titolari · {inferFormation(countRoles(roster, pick.playerIds)).id}</h3>
          <ul className="gd-list">
            {starters.map((id) => (
              <li className="adl-player" key={id}>
                <button type="button" className="adl-swap" aria-label={`Cambia ${byId.get(id)?.name ?? "calciatore"}`} onClick={() => setSwapping(id)}>
                  {chip(id)}
                  {person(id)}
                  <span className="adl-swap-mark" aria-hidden="true">⇅</span>
                </button>
                <button type="button" className="adl-arm" aria-pressed={pick.captainId === id} aria-label={`Capitano: ${byId.get(id)?.name ?? ""}`} onClick={() => arm("captainId", id)}>C</button>
                <button type="button" className="adl-arm" aria-pressed={pick.viceId === id} aria-label={`Vice: ${byId.get(id)?.name ?? ""}`} onClick={() => arm("viceId", id)}>V</button>
              </li>
            ))}
          </ul>
          <h3 className="sa-cap">Panchina, in ordine di ingresso</h3>
          <ol className="gd-list">
            {pick.benchIds.map((id, position) => (
              <li className="adl-player" key={id}>
                <span className="adl-swap">
                  <span className="gd-rank">{position + 1}</span>
                  {chip(id)}
                  {person(id)}
                </span>
                <button type="button" className="adl-arm" aria-label={`Sposta più su ${byId.get(id)?.name ?? ""}`} disabled={position === 0} onClick={() => raise(position)}>↑</button>
              </li>
            ))}
          </ol>
          <div className="adl-save">
            {issue ? <p className="gd-message" data-tone="bad" role="status">{issue}</p> : null}
            <button className="sa-btn sa-btn-gold" type="button" disabled={pending || Boolean(issue)} onClick={save}>Salva la formazione</button>
          </div>
        </>
      ) : null}
      {swapping ? (
        <WheelPicker
          title="Chi entra"
          items={candidates(swapping).map((id) => ({ id, label: byId.get(id)?.name ?? "Calciatore", role: byId.get(id)?.role, sub: byId.get(id)?.club }))}
          selectedId={null}
          emptyText="Nessun panchinaro può entrare al suo posto."
          confirmOnActiveTap
          onConfirm={(id) => swap(swapping, id)}
          onClose={() => setSwapping(null)}
        />
      ) : null}
    </>
  );
}
