"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTapGuard } from "@/components/useTapGuard";
import {
  BONUS_FIELDS,
  defaultPhases,
  directCupPhases,
  GAME_MODES,
  gameModeOf,
  hybridPhases,
  isDirectCup,
  type GameMode,
  type GoalBand,
  type LeaguePhase,
  type LeagueRules,
} from "@/lib/league-rules";
import { cupPlanDays, suggestedQualifiers, type CupSettings } from "@/lib/cup";
import { CupPlanner } from "@/components/leagues/CupPlanner";
import { scoringHistoryLines } from "@/lib/scoring-history";
import { BusyLabel } from "@/components/BusyLabel";
import { useShown } from "@/components/ShowMore";
import { CopyInviteLink, ShareJoinCode } from "@/components/leagues/CopyInviteLink";
import { BonusRow, Switch } from "@/components/leagues/LeagueFields";
import type { LeagueDetail } from "@/lib/types";
import { startedChampionship } from "@/lib/league-rules";

/** Solo le scelte dell'admin: ciò che scrive il server (storico, calendario, tabellone) non conta. */
function editable(value: { name: string; startMatchday: number; endMatchday: number; rules: LeagueRules }) {
  const rules: Record<string, unknown> = { ...value.rules, cup: { ...value.rules.cup, seeds: undefined, out: undefined, gone: undefined } };
  for (const written of ["scoringHistory", "lateEntryKept", "pointAdjustments", "h2h"]) delete rules[written];
  return JSON.stringify({ ...value, rules });
}

/** Una parte delle impostazioni: chiusa mostra il titolo e le scelte di adesso. */
function Section({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  return (
    <details className="set-section">
      <summary>
        <span>
          <strong>{title}</strong>
          <small>{summary}</small>
        </span>
        <i aria-hidden="true">›</i>
      </summary>
      <div className="stack set-body">{children}</div>
    </details>
  );
}

export function LeagueAdminPanel({
  league,
  pending,
  onSave,
  onRemove,
  onGrant,
  onRevoke,
  onTransfer,
  onDissolve,
}: {
  league: LeagueDetail;
  pending: boolean;
  onSave: (input: {
    name: string;
    startMatchday: number;
    endMatchday: number;
    regenerateCode?: boolean;
    rules?: LeagueRules;
  }) => Promise<void>;
  onRemove: (fantasyTeamId: string) => Promise<void>;
  onGrant: (userId: string) => Promise<void>;
  onRevoke: (userId: string) => Promise<void>;
  onTransfer: (userId: string) => Promise<void>;
  onDissolve: (confirmName: string) => Promise<void>;
}) {
  const members = useShown(league.participants, 50);
  const [name, setName] = useState(league.name);
  const [startMatchday, setStartMatchday] = useState(league.startMatchday);
  const [endMatchday, setEndMatchday] = useState(league.endMatchday);
  const [rules, setRules] = useState<LeagueRules>(league.rules);
  const [confirm, setConfirm] = useState<null | { kind: "remove" | "grant" | "revoke" | "transfer" | "dissolve"; id: string; label: string }>(null);
  const [typedName, setTypedName] = useState("");
  const [dissolveStep, setDissolveStep] = useState(1);
  const taps = useTapGuard();
  const mode = gameModeOf(rules);
  const format = GAME_MODES.find((item) => item.id === mode) ?? GAME_MODES[0];
  const lastMatchday = league.roundCount > 0 ? league.roundCount : 38;
  const [expected, setExpected] = useState(() => Math.max(2, league.participants.length, league.rules.maxMembers ?? 0));
  /** A coppa iniziata formato, giornate e tabellone non si toccano. */
  const [cupLocked, setCupLocked] = useState(false);
  useEffect(() => {
    if (league.rules.format !== "hybrid") return;
    let cancelled = false;
    // Se non si riesce a chiedere, ci pensa il server a rifiutare le modifiche.
    void fetch(`/api/leagues/${league.id}/cup`)
      .then(async (response) => (response.ok ? await response.json() as { locked?: boolean } : null))
      .then((body) => { if (!cancelled && body?.locked) setCupLocked(true); })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [league.id, league.rules.format]);

  const hybrid = rules.format === "hybrid";
  const direct = isDirectCup(rules);
  const seats = rules.enrollment === "closed";
  /** Le squadre su cui si disegna il tabellone: i posti, oppure quelle previste. */
  const planned = seats ? rules.maxMembers ?? expected : expected;
  const regularFormat = rules.phases.find((phase) => phase.kind === "regular")?.format ?? "classic";
  const knockout = rules.phases.find((phase) => phase.kind === "knockout");
  /** Le fasi come si vedono e si salvano: la coppa finisce sempre con l'ultima giornata. */
  const phases = direct
    ? directCupPhases(rules.cup, startMatchday, planned, lastMatchday)
    : hybrid
      ? hybridPhases(regularFormat, startMatchday, endMatchday, knockout ? knockout.toMatchday - knockout.fromMatchday + 1 : cupPlanDays(rules.cup, planned))
      : rules.phases;
  /** Nell'eliminazione diretta l'ultima giornata segue il tabellone. */
  const finish = direct ? (cupLocked ? league.endMatchday : phases[0].toMatchday) : endMatchday;

  /** Ciò che si può cambiare in questa pagina, per sapere se c'è qualcosa da salvare. */
  const draft = editable({ name, startMatchday, endMatchday: finish, rules: { ...rules, phases } });
  const [opened] = useState(draft);
  const dirty = draft !== opened && draft !== editable({ name: league.name, startMatchday: league.startMatchday, endMatchday: league.endMatchday, rules: league.rules });

  function ask(kind: "remove" | "grant" | "revoke" | "transfer" | "dissolve", id: string, label: string) {
    setTypedName("");
    setDissolveStep(1);
    setConfirm({ kind, id, label });
  }

  function commit() {
    if (!confirm) return;
    if (confirm.kind === "dissolve" && dissolveStep < 3) {
      setDissolveStep(dissolveStep + 1);
      return;
    }
    const next = confirm;
    setConfirm(null);
    if (next.kind === "remove") void onRemove(next.id);
    if (next.kind === "grant") void onGrant(next.id);
    if (next.kind === "revoke") void onRevoke(next.id);
    if (next.kind === "transfer") void onTransfer(next.id);
    if (next.kind === "dissolve") void onDissolve(typedName);
  }

  function setMode(value: GameMode) {
    const savedMode = gameModeOf(league.rules);
    // Lasciando l'eliminazione diretta la lega torna a durare fino in fondo al campionato.
    const end = direct && value !== "knockout" ? (savedMode === "knockout" ? lastMatchday : league.endMatchday) : endMatchday;
    if (end !== endMatchday) setEndMatchday(end);
    setRules((current) => {
      const wanted = value === "knockout" ? "hybrid" : value;
      const next = { ...current, format: wanted, ranking: wanted === "h2h" ? "head_to_head" as const : "sum" as const };
      // Tornando alla modalità salvata tornano le sue fasi.
      if (value === savedMode) return { ...next, phases: league.rules.phases, cup: league.rules.cup };
      if (value === "knockout") return { ...next, cup: { ...current.cup, qualifiers: 0 }, phases: directCupPhases(current.cup, startMatchday, planned, lastMatchday) };
      if (value !== "hybrid") return { ...next, phases: defaultPhases(value, startMatchday, end) };
      const cup = { ...current.cup, qualifiers: suggestedQualifiers(planned) };
      return { ...next, cup, phases: hybridPhases(current.format === "h2h" ? "h2h" : "classic", startMatchday, end, cupPlanDays(cup, planned)) };
    });
  }

  /** Cambiando il tabellone si riservano le giornate che gli servono. */
  function setCup(patch: Partial<CupSettings>, teams = planned) {
    setRules((current) => {
      const cup = { ...current.cup, ...patch };
      return {
        ...current,
        cup,
        phases: direct
          ? directCupPhases(cup, startMatchday, teams, lastMatchday)
          : hybridPhases(regularFormat, startMatchday, endMatchday, cupPlanDays(cup, teams)),
      };
    });
  }

  function setTeams(teams: number) {
    setExpected(teams);
    if (seats) setRules((current) => ({ ...current, maxMembers: teams }));
    if (!direct && rules.cup.qualifiers === 0) setCup({}, teams);
  }

  function setRegular(value: LeaguePhase["format"]) {
    setRules((current) => ({ ...current, phases: phases.map((phase) => (phase.kind === "regular" ? { ...phase, format: value } : phase)) }));
  }

  function setEnrollment(enrollment: LeagueRules["enrollment"]) {
    setRules((current) => ({
      ...current,
      enrollment,
      maxMembers: enrollment === "closed" ? current.maxMembers ?? Math.max(8, league.participants.length) : null,
    }));
  }

  function setBand(index: number, field: keyof GoalBand, value: string) {
    const parsed = Number(value.replace(",", "."));
    if (!Number.isFinite(parsed)) return;
    setRules((current) => ({
      ...current,
      goalBands: current.goalBands.map((band, bandIndex) => (
        bandIndex === index ? { ...band, [field]: field === "goals" ? Math.max(0, Math.trunc(parsed)) : parsed } : band
      )),
    }));
  }

  return (
    <div className="stack">
      <Section title="Inviti e partecipanti" summary={`Codice ${league.joinCode} · ${league.participants.length} squadre`}>
        <div className="code">{league.joinCode}</div>
        <div className="row">
          <CopyInviteLink code={league.joinCode} />
          <ShareJoinCode code={league.joinCode} />
          <button className="ghost" type="button" disabled={pending} onClick={() => void onSave({ name: league.name, startMatchday: league.startMatchday, endMatchday: league.endMatchday, regenerateCode: true })}>
            Genera un nuovo codice
          </button>
        </div>
        <ul className="list">
          {members.shown.map((participant) => {
            const role = participant.role ?? "member";
            const handle = participant.displayName || participant.teamName;
            return (
              <li className="person" key={participant.fantasyTeamId}>
                <span className="person-main">
                  <strong>{participant.teamName}</strong>
                  {participant.displayName ? <span className="small muted">{participant.displayName}</span> : null}
                  {role === "owner" ? <span className="small muted">Amministratore</span> : null}
                  {role === "admin" ? <span className="small muted">Admin di lega</span> : null}
                </span>
                <span className="row">
                  {league.isOwner && role === "member" && participant.userId ? (
                    <button className="text-button" type="button" disabled={pending} onClick={() => ask("grant", participant.userId, handle)}>
                      Rendi admin
                    </button>
                  ) : null}
                  {league.isOwner && role === "admin" ? (
                    <button className="text-button" type="button" disabled={pending} onClick={() => ask("revoke", participant.userId, handle)}>
                      Revoca admin
                    </button>
                  ) : null}
                  {league.isOwner && role !== "owner" && participant.userId ? (
                    <button className="text-button" type="button" disabled={pending} onClick={() => ask("transfer", participant.userId, handle)}>
                      Rendi presidente
                    </button>
                  ) : null}
                  {role !== "owner" ? (
                    <button className="text-button" type="button" disabled={pending} onClick={() => ask("remove", participant.fantasyTeamId, participant.teamName)}>
                      Rimuovi
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
        {members.more}
        {league.isOwner ? (
          <p className="small muted">Un admin di lega gestisce inviti, partecipanti e regole. Il Laboratorio globale resta solo del super admin.</p>
        ) : <p className="small muted">Sei admin di questa lega. Non hai accesso al Laboratorio globale.</p>}
        {league.isOwner ? (
          <button className="danger" type="button" disabled={pending} onClick={() => ask("dissolve", league.id, league.name)}>
            Sciogli la lega
          </button>
        ) : null}
        {confirm ? (
          <div className="modal-backdrop confirm-backdrop" role="presentation">
            <div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="member-confirm-title">
              <h2 id="member-confirm-title">
                {confirm.kind === "remove" ? "Togliere il partecipante?"
                  : confirm.kind === "grant" ? "Nominare admin di lega?"
                    : confirm.kind === "transfer" ? "Trasferire la presidenza?"
                      : confirm.kind === "dissolve" ? ["Sciogliere la lega?", "Sei davvero sicuro?", "Ultima conferma"][dissolveStep - 1]
                        : "Revocare l'admin?"}
              </h2>
              <p style={confirm.kind === "dissolve" ? { whiteSpace: "pre-line" } : undefined}>
                {confirm.kind === "remove"
                  ? `${confirm.label} esce dalla lega. La scelta non parte finché non confermi.`
                  : confirm.kind === "transfer"
                    ? `${confirm.label} diventa presidente della lega. Tu resti come partecipante e non potrai più riprendere il ruolo da solo.`
                    : confirm.kind === "dissolve"
                      ? dissolveText(dissolveStep, confirm.label, league.participants.length)
                  : confirm.kind === "grant"
                    ? `${confirm.label} potrà modificare regole e partecipanti di questa lega.`
                    : `${confirm.label} torna partecipante e non modifica più le regole.`}
              </p>
              {confirm.kind === "dissolve" && dissolveStep === 3 ? (
                <label>
                  Per confermare scrivi il nome della lega: <strong>{confirm.label}</strong>
                  <input value={typedName} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(event) => setTypedName(event.target.value)} />
                </label>
              ) : null}
              <div className="row">
                <button className={confirm.kind === "remove" || confirm.kind === "dissolve" ? "danger solid" : "primary"} type="button" disabled={confirm.kind === "dissolve" && dissolveStep === 3 && typedName !== confirm.label} onClick={commit}>
                  {confirm.kind === "remove" ? "Togli dalla lega"
                    : confirm.kind === "grant" ? "Nomina admin"
                      : confirm.kind === "transfer" ? "Trasferisci"
                        : confirm.kind === "dissolve" ? (dissolveStep === 1 ? "Ho capito, continua" : dissolveStep === 2 ? "Sì, voglio sciogliere" : "Sciogli la lega per sempre")
                          : "Revoca admin"}
                </button>
                <button className="ghost" type="button" onClick={() => setConfirm(null)}>Annulla</button>
              </div>
            </div>
          </div>
        ) : null}
      </Section>

      <form
        id="league-rules-form"
        className="stack"
        data-pending={pending}
        onSubmit={(event) => { event.preventDefault(); if (taps.locked) return; void onSave({ name, startMatchday, endMatchday: finish, rules: { ...rules, phases } }); }}
        /* Un valore non ammesso in una sezione chiusa la apre, così si vede cosa correggere. */
        onInvalidCapture={(event) => (event.target as HTMLElement).closest("details")?.setAttribute("open", "")}
      >
        <Section title="Formato" summary={`${format.label} · giornate ${startMatchday}–${finish}`}>
          <label>
            Nome della lega
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="row">
            <label>
              Dalla giornata
              <input type="number" min={1} value={startMatchday} disabled={cupLocked || startedChampionship(league.rules)} onChange={(event) => setStartMatchday(Number(event.target.value))} />
            </label>
            <label>
              Alla giornata
              <input type="number" min={1} value={finish} disabled={cupLocked || direct} onChange={(event) => setEndMatchday(Number(event.target.value))} />
            </label>
          </div>
          <label>
            Modalità di gioco
            <select value={mode} disabled={cupLocked || startedChampionship(league.rules)} onChange={(event) => setMode(event.target.value as GameMode)}>
              {GAME_MODES.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <p className="small muted">{format.detail}</p>
          {direct ? <p className="small muted">L&apos;ultima giornata segue la finale: si sposta con il numero di squadre iscritte.</p> : null}
          {hybrid ? (
            <div className="stack">
              <h3>Coppa</h3>
              {cupLocked ? <p className="banner">La coppa è già iniziata: formato, giornate e tabellone non si cambiano più.</p> : null}
              <CupPlanner
                cup={rules.cup}
                phases={phases}
                teams={planned}
                direct={direct}
                seats={seats}
                disabled={cupLocked || pending}
                onCup={setCup}
                onTeams={setTeams}
                onRegular={setRegular}
              />
            </div>
          ) : null}
          <label>
            Visibilità
            <select
              value={rules.visibility}
              onChange={(event) => setRules((current) => ({ ...current, visibility: event.target.value === "public" ? "public" : "private" }))}
            >
              <option value="private">Privata: si entra con il codice invito</option>
              <option value="public">Pubblica: compare tra le leghe pubbliche</option>
            </select>
          </label>
          <label>
            Iscrizioni
            <select
              value={rules.enrollment}
              onChange={(event) => setEnrollment(event.target.value === "closed" ? "closed" : "open")}
            >
              <option value="open">
                {direct
                  ? "Aperte fino alla chiusura delle formazioni della prima giornata"
                  : hybrid ? "Aperte con ingresso in media, fino all'inizio della coppa" : "Aperte, con ingresso in media"}
              </option>
              <option value="closed">Numero chiuso: si entra solo prima dell&apos;inizio</option>
            </select>
          </label>
          {rules.enrollment === "closed" ? (
            <label>
              Posti
              <input
                type="number"
                min={Math.max(2, league.participants.length)}
                value={rules.maxMembers ?? 8}
                onChange={(event) => setRules((current) => ({ ...current, maxMembers: Number(event.target.value) }))}
              />
            </label>
          ) : null}
          {startedChampionship(league.rules) ? (
            <p className="small muted">Il campionato è avviato: non entra più nessuno, e formato e giornata di inizio non cambiano.</p>
          ) : null}
          {league.rules.enrollment !== "closed" && rules.enrollment === "closed" ? (
            <p className="small muted">Chi è già nella lega conserva la sua media di ingresso. A lega iniziata non entra più nessuno, anche se restano posti.</p>
          ) : null}
        </Section>
        <Section title="Punteggi" summary={[rules.defenseEnabled ? "Difesa sì" : "Difesa no", rules.captainEnabled ? "capitano sì" : "capitano no", rules.cleanSheetEnabled ? "imbattibilità sì" : "imbattibilità no"].join(" · ")}>
          <p className="small muted">
            Bonus e malus, imbattibilità, capitano e modificatore difesa: a lega iniziata, quando salvi ti chiedo se valgono da ora o per tutte le giornate.
            Le altre regole valgono per tutta la lega, anche per le giornate già giocate.
          </p>
          <Switch label="Modificatore difesa" checked={rules.defenseEnabled} onChange={(defenseEnabled) => setRules((current) => ({ ...current, defenseEnabled }))} />
          <Switch label="Bonus capitano" checked={rules.captainEnabled} onChange={(captainEnabled) => setRules((current) => ({ ...current, captainEnabled }))} />
          {rules.captainEnabled ? (
            <label>
              Moltiplicatore capitano
              <select
                value={String(rules.captainMultiplier)}
                onChange={(event) => {
                  const parsed = Number(event.target.value);
                  const captainMultiplier = parsed === 1.5 || parsed === 2 ? parsed : 1;
                  setRules((current) => ({ ...current, captainMultiplier }));
                }}
              >
                <option value="1">Fascia sul voto</option>
                <option value="1.5">×1,5 sui fantapunti del capitano</option>
                <option value="2">×2 sui fantapunti del capitano</option>
              </select>
            </label>
          ) : null}
          <Switch label="Imbattibilità portiere" checked={rules.cleanSheetEnabled} onChange={(cleanSheetEnabled) => setRules((current) => ({ ...current, cleanSheetEnabled }))} />
          {rules.cleanSheetEnabled ? (
            <label>
              Punti imbattibilità
              <input
                inputMode="decimal"
                value={String(rules.cleanSheetPoints)}
                onChange={(event) => {
                  const parsed = Number(event.target.value.replace(",", "."));
                  if (!Number.isFinite(parsed)) return;
                  setRules((current) => ({ ...current, cleanSheetPoints: parsed }));
                }}
              />
            </label>
          ) : null}
          <h3>Bonus e malus</h3>
          <p className="small muted">Togli la spunta alle voci che non vuoi contare.</p>
          <div className="lg-bonus">
            {BONUS_FIELDS.map((field) => (
              <BonusRow
                key={field.key}
                label={field.label}
                enabled={rules.bonusEnabled[field.key] !== false}
                value={rules.bonusMalus[field.key]}
                onToggle={(next) => setRules((current) => ({ ...current, bonusEnabled: { ...current.bonusEnabled, [field.key]: next } }))}
                onChange={(value) => setRules((current) => ({ ...current, bonusMalus: { ...current.bonusMalus, [field.key]: value } }))}
              />
            ))}
          </div>
          {league.rules.scoringHistory.length > 0 ? (
            <div className="stack">
              <h3>Valori delle giornate passate</h3>
              <ul className="list">
                {scoringHistoryLines(league.rules.scoringHistory).map((line) => <li className="small muted" key={line}>{line}</li>)}
              </ul>
            </div>
          ) : null}
          {rules.format === "h2h" || (hybrid && !direct && regularFormat === "h2h") ? (
            <div className="stack">
              <h3>Soglie gol</h3>
              <p className="small muted">Da questi fantapunti in su, la squadra segna i gol indicati. Sotto la prima soglia il gol è 0.</p>
              {rules.goalBands.map((band, index) => (
                <div className="row" key={`${band.min}-${index}`}>
                  <label>
                    Da fantapunti
                    <input inputMode="decimal" value={String(band.min)} onChange={(event) => setBand(index, "min", event.target.value)} />
                  </label>
                  <label>
                    Gol
                    <input inputMode="numeric" value={String(band.goals)} onChange={(event) => setBand(index, "goals", event.target.value)} />
                  </label>
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => setRules((current) => ({ ...current, goalBands: current.goalBands.filter((_, bandIndex) => bandIndex !== index) }))}
                  >
                    Togli
                  </button>
                </div>
              ))}
              <button
                className="ghost"
                type="button"
                onClick={() => setRules((current) => ({ ...current, goalBands: [...current.goalBands, { min: 66, goals: 1 }] }))}
              >
                Aggiungi soglia
              </button>
            </div>
          ) : null}
        </Section>
        <Section title="Formazioni e rinvii" summary={`${rules.missedLineup === "penalty" ? "Penalità fissa" : "Ultima formazione inviata"} · rinviate: ${rules.postponement === "no_vote" ? "S.V." : "6 politico"}`}>
          <label>
            Formazione non inviata
            <select
              value={rules.missedLineup}
              onChange={(event) => setRules((current) => ({
                ...current,
                missedLineup: event.target.value === "penalty" ? "penalty" : "carry",
              }))}
            >
              <option value="carry">Ultima formazione inviata</option>
              <option value="penalty">Penalità fissa</option>
            </select>
          </label>
          {rules.missedLineup === "penalty" ? (
            <label>
              Punti della penalità
              <input
                inputMode="decimal"
                value={String(rules.missedLineupPenalty)}
                onChange={(event) => {
                  const parsed = Number(event.target.value.replace(",", "."));
                  if (!Number.isFinite(parsed)) return;
                  setRules((current) => ({ ...current, missedLineupPenalty: parsed }));
                }}
              />
            </label>
          ) : null}
          <label>
            Partite rinviate
            <select
              value={rules.postponement}
              onChange={(event) => setRules((current) => ({
                ...current,
                postponement: event.target.value === "no_vote" ? "no_vote" : "political_six",
              }))}
            >
              <option value="political_six">6 politico: resta in campo e prende 6</option>
              <option value="no_vote">S.V.: senza voto, entra la panchina</option>
            </select>
          </label>
        </Section>
        <Section title="Rose e mercato" summary={`${rules.exclusiveRosters ? "Rose esclusive" : "Rose libere"} · ${rules.checkpoints.length === 1 ? "1 checkpoint" : `${rules.checkpoints.length} checkpoint`}`}>
          <Switch label="Rose esclusive" checked={rules.exclusiveRosters} onChange={(exclusiveRosters) => setRules((current) => ({ ...current, exclusiveRosters }))} />
          <div className="stack checkpoint-editor">
            <h3>Checkpoint di mercato</h3>
            <p className="small muted">Ogni scheda è una finestra dopo quella giornata. I cambi massimi valgono finché la giornata successiva non è calcolata. Resta il vincolo di un calciatore per club.</p>
            {rules.checkpoints.map((item, index) => (
              <article className="person-card" key={`${item.afterMatchday}-${index}`}>
                <strong>Checkpoint {index + 1}</strong>
                <div className="person-card-meta">
                  <span className="status-pill">Dopo la giornata {item.afterMatchday}</span>
                  <span className="small">{item.changes} cambi</span>
                </div>
                <label>
                  Dopo la giornata
                  <input
                    type="number"
                    min={1}
                    value={item.afterMatchday}
                    disabled={pending || taps.locked}
                    onChange={(event) => {
                      const afterMatchday = Number(event.target.value);
                      setRules((current) => ({
                        ...current,
                        checkpoints: current.checkpoints.map((checkpoint, checkpointIndex) => (
                          checkpointIndex === index ? { ...checkpoint, afterMatchday } : checkpoint
                        )),
                      }));
                    }}
                  />
                </label>
                <label>
                  Cambi massimi
                  <input
                    type="number"
                    min={1}
                    value={item.changes}
                    disabled={pending || taps.locked}
                    onChange={(event) => {
                      const changes = Number(event.target.value);
                      setRules((current) => ({
                        ...current,
                        checkpoints: current.checkpoints.map((checkpoint, checkpointIndex) => (
                          checkpointIndex === index ? { ...checkpoint, changes } : checkpoint
                        )),
                      }));
                    }}
                  />
                </label>
                <button
                  className="ghost"
                  type="button"
                  disabled={pending || taps.locked}
                  aria-busy={taps.busyId === `drop-${index}`}
                  onClick={() => taps.hold(`drop-${index}`, () => setRules((current) => ({
                    ...current,
                    checkpoints: current.checkpoints.filter((_, checkpointIndex) => checkpointIndex !== index),
                  })))}
                >
                  {taps.busyId === `drop-${index}` ? <span className="spinner" aria-hidden="true" /> : null}
                  Togli
                </button>
              </article>
            ))}
            <button
              className="ghost"
              type="button"
              disabled={pending || taps.locked}
              aria-busy={taps.busyId === "add-checkpoint"}
              onClick={() => taps.hold("add-checkpoint", () => setRules((current) => ({
                ...current,
                checkpoints: [...current.checkpoints, { afterMatchday: 10, changes: 3 }],
              })))}
            >
              {taps.busyId === "add-checkpoint" ? <span className="spinner" aria-hidden="true" /> : null}
              Aggiungi checkpoint
            </button>
          </div>
        </Section>
      </form>
      {/* La barra compare solo quando c'è qualcosa da salvare: così non copre la pagina. */}
      {dirty || pending ? (
        <div className="thumb-bar">
          <button className="primary" type="submit" form="league-rules-form" disabled={pending || taps.locked || name.trim().length < 2} aria-busy={pending}>
            <BusyLabel pending={pending} idle="Salva la lega" busy="Salvataggio..." />
          </button>
        </div>
      ) : (
        <p className="small muted set-note">Apri una sezione per cambiarla. «Salva la lega» compare quando modifichi qualcosa.</p>
      )}
    </div>
  );
}

/** Le tre schermate dello scioglimento: cosa succede, ultimo avviso, conferma col nome. */
function dissolveText(step: number, name: string, people: number) {
  if (step === 1) {
    return [
      `Stai per sciogliere «${name}».`,
      "",
      `• La lega sparisce per tutti i ${people} partecipanti.`,
      "• Classifiche, regolamento, bacheca, badge e codice di invito vengono cancellati.",
      "• Le squadre dei giocatori restano nei loro account.",
      "• Nell'app non c'è modo di annullare.",
      "• Tutti i partecipanti ricevono un avviso che la lega è stata sciolta.",
    ].join("\n");
  }
  if (step === 2) {
    return [
      `Davvero vuoi sciogliere «${name}»?`,
      "",
      `Non è una pausa: la lega viene eliminata subito e ${people} persone ricevono la notifica. Una copia dei dati resta solo nel registro delle azioni, recuperabile solo da chi gestisce il sito, non dall'app.`,
      "",
      "Se hai dubbi, premi Annulla.",
    ].join("\n");
  }
  return `Per confermare scrivi qui sotto il nome esatto della lega. «${name}» sarà eliminata per tutti e non si potrà annullare.`;
}
