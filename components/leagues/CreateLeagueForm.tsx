"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { BonusRow, Stepper, Switch } from "@/components/leagues/LeagueFields";
import {
  BONUS_FIELDS,
  DEFAULT_LEAGUE_RULES,
  defaultPhases,
  directCupPhases,
  GAME_MODES,
  hybridPhases,
  type GameMode,
  type LeaguePhase,
  type LeagueRules,
} from "@/lib/league-rules";
import { CupPlanner } from "@/components/leagues/CupPlanner";
import { cupCapacity, cupPlanDays, MAX_CUP_TEAMS, cupRoundName, cupSchedule, cupSize, suggestedQualifiers, type CupSettings } from "@/lib/cup";

const STEPS = ["Nome e modalità", "Punteggi", "Chi può entrare", "Rose e mercato", "Formazioni e rinvii"] as const;
/**
 * Le leghe con la coppa hanno un passo in più, per disegnare il tabellone: viene dopo
 * «Chi può entrare», perché a numero chiuso le squadre sono i posti.
 */
const CUP_STEPS = ["Nome e modalità", "Chi può entrare", "Coppa", "Punteggi", "Rose e mercato", "Formazioni e rinvii"] as const;
const START_HINT = "Con gli scontri diretti il campionato parte quando dai il via dalla pagina della lega: fino ad allora si può entrare, poi non più.";
/** Le squadre previste finché non si scrive un numero. */
const EXPECTED_TEAMS = 8;

/** Le giornate del campionato: `next` è la prima ancora da chiudere. */
export type SeasonCalendar = { next: number; last: number; nextDeadlineAt: string | null };

export type NewLeague = { name: string; rules: LeagueRules; startMatchday: number; endMatchday: number };

const DEADLINE = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

function Choices<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T;
  options: readonly { id: T; label: string; detail?: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <fieldset className="lg-choices">
      <legend>{legend}</legend>
      {options.map((option) => (
        <label key={option.id} className="lg-choice">
          <input type="radio" name={name} value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} />
          <span className="lg-radio" aria-hidden="true" />
          <span className="lg-choice-text">
            <strong>{option.label}</strong>
            {option.detail ? <small>{option.detail}</small> : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Matchday({ label, value, from, to, onChange }: { label: string; value: number; from: number; to: number; onChange: (next: number) => void }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: Math.max(to - from + 1, 1) }, (_, index) => from + index).map((number) => (
          <option key={number} value={number}>Giornata {number}</option>
        ))}
      </select>
    </label>
  );
}

/** Creazione di una lega in cinque passi. Le scelte restano mentre si va avanti e indietro. */
export function CreateLeagueForm({ pending, calendar, onCreate }: {
  pending: boolean;
  calendar: SeasonCalendar | null;
  onCreate: (league: NewLeague) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [step, setStep] = useState(0);
  const [rules, setRules] = useState<LeagueRules>(DEFAULT_LEAGUE_RULES);
  /** null finché non si sceglie: vale la prima giornata da chiudere e la fine del campionato. */
  const [pickedStart, setPickedStart] = useState<number | null>(null);
  const [pickedEnd, setPickedEnd] = useState<number | null>(null);
  // Nelle leghe «A fasi» le giornate di regular season e coppa seguono il tabellone.
  const [regularFormat, setRegularFormat] = useState<LeaguePhase["format"]>("classic");
  const [expected, setExpected] = useState(EXPECTED_TEAMS);
  /** Finché non si sceglie quante vanno in coppa, vale il numero consigliato. */
  const [pickedCup, setPickedCup] = useState(false);
  /** Eliminazione diretta: una lega «A fasi» senza regular season. */
  const [direct, setDirect] = useState(false);
  const progress = useRef<HTMLDivElement>(null);
  /** Il passo è cambiato con «Avanti» o «Indietro». */
  const moved = useRef(false);
  // Cambiando passo si riparte dall'alto: senza, si resta all'altezza del tasto appena toccato.
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    progress.current?.scrollIntoView({ block: "start" });
  }, [step]);
  const next = calendar?.next ?? 1;
  const last = calendar?.last ?? 38;
  const start = Math.min(Math.max(pickedStart ?? next, next), last);
  const end = Math.min(Math.max(pickedEnd ?? last, start), last);
  const hybrid = rules.format === "hybrid";
  const knockoutOnly = hybrid && direct;
  const mode: GameMode = knockoutOnly ? "knockout" : rules.format;
  /** Con i posti contati il tabellone si disegna sui posti. */
  const seats = rules.enrollment === "closed";
  const teams = seats ? rules.maxMembers ?? EXPECTED_TEAMS : expected;
  // Il consigliato segue il numero di squadre, ovunque lo si scriva, finché non si sceglie.
  const cup = pickedCup ? rules.cup : { ...rules.cup, qualifiers: suggestedQualifiers(teams) };
  const phases = knockoutOnly
    ? directCupPhases(cup, start, teams, last)
    : hybrid
      ? hybridPhases(regularFormat, start, end, cupPlanDays(cup, teams))
      : defaultPhases(rules.format, start, end);
  /** L'ultima giornata: nell'eliminazione diretta è quella della finale. */
  const finish = knockoutOnly ? phases[0].toMatchday : end;
  const steps: readonly string[] = hybrid ? CUP_STEPS : STEPS;
  const current = steps[step];
  const nameOk = name.trim().length >= 2;
  const final = step === steps.length - 1;
  /** Che cosa impedisce di andare avanti, oltre al nome. */
  const blocked = knockoutOnly && teams > cupCapacity(last - start + 1)
    ? current === "Coppa" || final
    : hybrid && !direct && end <= start;
  const ready = nameOk && calendar !== null && !blocked;
  const headToHead = rules.format === "h2h" || (hybrid && !direct && regularFormat === "h2h");
  const cupPhase = phases.find((phase) => phase.kind === "knockout");
  const cupRounds = cupPhase
    ? cupSchedule(cupSize(knockoutOnly ? 0 : cup.qualifiers, teams, cupPhase.toMatchday - cupPhase.fromMatchday + 1), cupPhase.fromMatchday, cupPhase.toMatchday)
    : [];
  const cupTeams = cupPhase ? cupSize(knockoutOnly ? 0 : cup.qualifiers, teams, cupPhase.toMatchday - cupPhase.fromMatchday + 1) : 0;

  function change(patch: Partial<LeagueRules>) {
    setRules((current) => ({ ...current, ...patch }));
  }

  function changeCup(patch: Partial<CupSettings>) {
    if (patch.qualifiers !== undefined) setPickedCup(true);
    change({ cup: { ...cup, ...patch } });
  }

  function changeExpected(next: number) {
    setExpected(next);
    // A numero chiuso il numero scritto qui sono i posti della lega.
    if (seats) change({ maxMembers: next });
  }

  function changeMode(next: GameMode) {
    const format = next === "knockout" ? "hybrid" : next;
    setDirect(next === "knockout");
    change({ format, ranking: format === "h2h" ? "head_to_head" : "sum" });
  }

  function changeRange(nextStart: number | null, nextEnd: number | null) {
    setPickedStart(nextStart);
    setPickedEnd(nextEnd);
  }

  function go(to: number) {
    moved.current = true;
    setStep(to);
  }

  async function submit() {
    // Il tasto Invio porta al passo successivo: la lega si crea solo all'ultimo passo.
    if (!ready) return;
    if (!final) {
      go(step + 1);
      return;
    }
    if (await onCreate({ name, rules: { ...rules, cup, phases }, startMatchday: start, endMatchday: finish })) {
      setName("");
      setStep(0);
      setRules(DEFAULT_LEAGUE_RULES);
      setRegularFormat("classic");
      setExpected(EXPECTED_TEAMS);
      setPickedCup(false);
      setDirect(false);
      changeRange(null, null);
    }
  }

  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="lg-progress" ref={progress}>
        <p><span>Passo {step + 1} di {steps.length}</span><strong>{current}</strong></p>
        <div aria-hidden="true">
          {steps.map((title, index) => <i key={title} data-done={index <= step} />)}
        </div>
      </div>
      {current === "Nome e modalità" ? (
        <>
          <label>
            Nome della lega
            <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="Lega degli uffici" />
          </label>
          <Choices<GameMode>
            legend="Modalità di gioco"
            name="lg-format"
            value={mode}
            options={GAME_MODES}
            onChange={changeMode}
          />
          {headToHead ? <p className="lg-hint">{START_HINT}</p> : null}
          {calendar ? (
            <>
              <Matchday label="Da quale giornata parte la lega?" value={start} from={next} to={last} onChange={(value) => changeRange(value, pickedEnd)} />
              <p className="lg-hint">
                Le giornate precedenti non contano.
                {calendar.nextDeadlineAt ? ` La giornata ${next} chiude ${DEADLINE.format(new Date(calendar.nextDeadlineAt))}.` : ""}
              </p>
              {knockoutOnly
                ? <p className="lg-hint">L&apos;ultima giornata non si sceglie: la lega finisce con la finale.</p>
                : <Matchday label="Ultima giornata" value={end} from={start} to={last} onChange={(value) => changeRange(pickedStart, value)} />}
            </>
          ) : <p className="lg-hint">Leggo le giornate del campionato…</p>}
          {hybrid ? <p className="lg-hint">Più avanti, al passo «Coppa», disegni il tabellone.</p> : null}
          {hybrid && !direct && calendar && end <= start ? <p className="banner">Per la coppa dopo la regular season servono almeno due giornate.</p> : null}
        </>
      ) : null}
      {current === "Coppa" ? (
        <CupPlanner
          cup={cup}
          phases={phases}
          teams={teams}
          direct={knockoutOnly}
          seats={seats}
          onCup={changeCup}
          onTeams={changeExpected}
          onRegular={setRegularFormat}
        />
      ) : null}
      {current === "Punteggi" ? (
        <>
          <Switch label="Modificatore difesa" checked={rules.defenseEnabled} onChange={(defenseEnabled) => change({ defenseEnabled })} />
          <Switch label="Bonus capitano" checked={rules.captainEnabled} onChange={(captainEnabled) => change({ captainEnabled })} />
          {rules.captainEnabled ? (
            <Choices<"1" | "1.5" | "2">
              legend="Quanto vale il capitano"
              name="lg-captain"
              value={String(rules.captainMultiplier) as "1" | "1.5" | "2"}
              options={[
                { id: "1", label: "Fascia sul voto" },
                { id: "1.5", label: "×1,5 sui fantapunti" },
                { id: "2", label: "×2 sui fantapunti" },
              ]}
              onChange={(value) => change({ captainMultiplier: Number(value) as LeagueRules["captainMultiplier"] })}
            />
          ) : null}
          <Switch label="Imbattibilità portiere" checked={rules.cleanSheetEnabled} onChange={(cleanSheetEnabled) => change({ cleanSheetEnabled })} />
          {rules.cleanSheetEnabled ? (
            <Stepper label="Punti imbattibilità" step={0.5} min={0} value={rules.cleanSheetPoints} onChange={(cleanSheetPoints) => change({ cleanSheetPoints })} />
          ) : null}
          <p className="lg-hint">Bonus e malus: togli la spunta alle voci che non vuoi contare.</p>
          <div className="lg-bonus">
            {BONUS_FIELDS.map((field) => (
              <BonusRow
                key={field.key}
                label={field.label}
                enabled={rules.bonusEnabled[field.key] !== false}
                value={rules.bonusMalus[field.key]}
                onToggle={(next) => change({ bonusEnabled: { ...rules.bonusEnabled, [field.key]: next } })}
                onChange={(value) => change({ bonusMalus: { ...rules.bonusMalus, [field.key]: value } })}
              />
            ))}
          </div>
          {headToHead ? (
            <>
              <p className="lg-hint">Soglie gol: da questi fantapunti in su la squadra segna i gol indicati.</p>
              {rules.goalBands.map((band, index) => (
                <div className="lg-pair" key={index}>
                  <Stepper label={`Soglia ${index + 1}: da punti`} step={1} min={0} value={band.min} onChange={(min) => change({ goalBands: rules.goalBands.map((item, at) => (at === index ? { ...item, min } : item)) })} />
                  <Stepper label={`Soglia ${index + 1}: gol`} step={1} min={0} value={band.goals} onChange={(goals) => change({ goalBands: rules.goalBands.map((item, at) => (at === index ? { ...item, goals } : item)) })} />
                  <button className="text-button" type="button" onClick={() => change({ goalBands: rules.goalBands.filter((_, at) => at !== index) })}>Togli la soglia</button>
                </div>
              ))}
              <button
                className="ghost"
                type="button"
                onClick={() => {
                  const top = rules.goalBands.at(-1);
                  change({ goalBands: [...rules.goalBands, { min: top ? top.min + 6 : 66, goals: top ? top.goals + 1 : 1 }] });
                }}
              >
                Aggiungi soglia
              </button>
            </>
          ) : null}
        </>
      ) : null}
      {current === "Chi può entrare" ? (
        <>
          <Choices<LeagueRules["visibility"]>
            legend="Visibilità"
            name="lg-visibility"
            value={rules.visibility}
            options={[
              { id: "private", label: "Privata", detail: "Si entra con il codice invito." },
              { id: "public", label: "Pubblica", detail: "Compare tra le leghe pubbliche." },
            ]}
            onChange={(visibility) => change({ visibility })}
          />
          <Choices<LeagueRules["enrollment"]>
            legend="Iscrizioni"
            name="lg-enrollment"
            value={rules.enrollment}
            options={[
              {
                id: "open",
                label: "Aperta",
                detail: knockoutOnly
                  ? "Si entra fino alla chiusura delle formazioni della prima giornata."
                  : hybrid ? "Con ingresso in media, fino all'inizio della coppa." : "Con ingresso in media.",
              },
              { id: "closed", label: "Numero chiuso", detail: "Decidi quanti posti ci sono. Si entra solo prima dell'inizio." },
            ]}
            onChange={(enrollment) => change({ enrollment, maxMembers: enrollment === "closed" ? (rules.maxMembers ?? (hybrid ? expected : 8)) : null })}
          />
          {rules.enrollment === "closed" ? (
            <Stepper label="Posti" step={1} min={2} max={MAX_CUP_TEAMS} value={rules.maxMembers ?? 8} onChange={(maxMembers) => change({ maxMembers })} />
          ) : null}
        </>
      ) : null}
      {current === "Rose e mercato" ? (
        <>
          <p className="lg-hint">La rosa non usa crediti. Vale un calciatore per club e i limiti di ruolo del listone.</p>
          <Switch
            label="Rose esclusive"
            detail="Un calciatore non può stare in due squadre di questa lega."
            checked={rules.exclusiveRosters}
            onChange={(exclusiveRosters) => change({ exclusiveRosters })}
          />
          <p className="lg-hint">Checkpoint di mercato: finestre per cambiare la rosa dopo la giornata scelta. Se non ne aggiungi, non ce ne sono.</p>
          {rules.checkpoints.map((item, index) => (
            <div className="lg-pair" key={index}>
              <Stepper label="Dopo la giornata" step={1} min={start} max={finish} value={item.afterMatchday} onChange={(afterMatchday) => change({ checkpoints: rules.checkpoints.map((other, at) => (at === index ? { ...other, afterMatchday } : other)) })} />
              <Stepper label="Cambi massimi" step={1} min={1} value={item.changes} onChange={(changes) => change({ checkpoints: rules.checkpoints.map((other, at) => (at === index ? { ...other, changes } : other)) })} />
              <button className="text-button" type="button" onClick={() => change({ checkpoints: rules.checkpoints.filter((_, at) => at !== index) })}>Togli il checkpoint</button>
            </div>
          ))}
          <button
            className="ghost"
            type="button"
            onClick={() => {
              const previous = rules.checkpoints.at(-1)?.afterMatchday;
              const afterMatchday = Math.min(previous === undefined ? start + 6 : previous + 6, finish);
              change({ checkpoints: [...rules.checkpoints, { afterMatchday, changes: 3 }] });
            }}
          >
            Aggiungi checkpoint
          </button>
        </>
      ) : null}
      {current === "Formazioni e rinvii" ? (
        <>
          <Choices<LeagueRules["missedLineup"]>
            legend="Formazione non inviata"
            name="lg-missed"
            value={rules.missedLineup}
            options={[
              { id: "carry", label: "Ultima formazione inviata", detail: "Si riusa quella precedente." },
              { id: "penalty", label: "Penalità fissa", detail: "Nessuna formazione automatica." },
            ]}
            onChange={(missedLineup) => change({ missedLineup })}
          />
          {rules.missedLineup === "penalty" ? (
            <Stepper label="Punti della penalità" step={0.5} value={rules.missedLineupPenalty} onChange={(missedLineupPenalty) => change({ missedLineupPenalty })} />
          ) : null}
          <Choices<LeagueRules["postponement"]>
            legend="Partite rinviate"
            name="lg-postponement"
            value={rules.postponement}
            options={[
              { id: "political_six", label: "6 politico", detail: "Il calciatore resta in campo e prende 6." },
              { id: "no_vote", label: "S.V.", detail: "È senza voto: entra la panchina." },
            ]}
            onChange={(postponement) => change({ postponement })}
          />
          <p className="lg-hint">
            <strong>{name.trim()}</strong>: {GAME_MODES.find((item) => item.id === mode)?.label.toLowerCase()}, dalla giornata {start} alla {finish}{hybrid && !direct && cupPhase ? `, con la coppa dalla ${cupPhase.fromMatchday}` : ""}. Le regole restano sulla lega e il calcolo le legge da lì.
          </p>
          {headToHead && hybrid ? <p className="lg-hint">{START_HINT}</p> : null}
          {hybrid && cupRounds.length > 0 ? (
            <p className="lg-hint">
              Tabellone con {teams} squadre ({cupTeams} in coppa): {cupRounds.map((matchdays, index) => `${cupRoundName(index, cupTeams).toLowerCase()} G${matchdays.length > 1 ? `${matchdays[0]}–${matchdays[matchdays.length - 1]}` : matchdays[0]}`).join(", ")}.
            </p>
          ) : null}
        </>
      ) : null}
      <div className="lg-actions">
        {step > 0 ? (
          <button key="back" className="ghost" type="button" onClick={() => go(step - 1)}>Indietro</button>
        ) : null}
        {/* Chiavi diverse: «Avanti» non deve trasformarsi nel tasto di invio mentre lo si tocca. */}
        {final ? (
          <button key="create" className="primary" type="submit" disabled={pending || !ready} aria-busy={pending}>
            <BusyLabel pending={pending} idle="Crea lega" busy="Creazione..." />
          </button>
        ) : (
          <button key="next" className="primary" type="button" disabled={!ready} onClick={() => go(step + 1)}>
            Avanti
          </button>
        )}
      </div>
    </form>
  );
}
