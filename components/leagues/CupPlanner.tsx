"use client";

import { Stepper } from "@/components/leagues/LeagueFields";
import {
  CUP_LENGTHS,
  CUP_SIZES,
  cupCapacity,
  cupDaysFor,
  cupRoundName,
  cupSchedule,
  cupSize,
  firstRoundPairs,
  MAX_CUP_TEAMS,
  suggestedQualifiers,
  type CupLength,
  type CupSettings,
} from "@/lib/cup";
import type { LeaguePhase } from "@/lib/league-rules";

/** Fino a quante sfide del primo turno si scrivono una per una. */
const SPELL_OUT = 16;

function days(matchdays: readonly number[]) {
  const first = matchdays[0];
  const last = matchdays[matchdays.length - 1];
  return first === last ? `giornata ${first}` : `giornate ${first}–${last}`;
}

const place = (seed: number) => `${seed}ª`;

/** «Le prime 5 saltano il primo turno», detto per l'eliminazione diretta o per la classifica. */
function skipping(byes: number[], direct: boolean) {
  if (direct) return `${byes.length} ${byes.length === 1 ? "squadra, estratta a sorte, passa" : "squadre, estratte a sorte, passano"} il primo turno senza giocare: così dal turno dopo il numero è pari fino alla finale.`;
  return byes.length <= 8 ? `Saltano il primo turno: ${byes.map(place).join(", ")}.` : `Le prime ${byes.length} saltano il primo turno.`;
}

/** Le scelte della coppa e il tabellone che ne esce, con le giornate di ogni turno. */
export function CupPlanner({
  cup,
  phases,
  teams,
  disabled = false,
  direct = false,
  seats = false,
  onCup,
  onTeams,
  onRegular,
}: {
  cup: Pick<CupSettings, "qualifiers" | "length">;
  phases: LeaguePhase[];
  /** Le squadre previste: servono a disegnare il tabellone. */
  teams: number;
  disabled?: boolean;
  /** Eliminazione diretta: niente regular season, entrano tutte, accoppiamenti a sorteggio. */
  direct?: boolean;
  /** La lega è a numero chiuso: il numero di squadre sono i posti. */
  seats?: boolean;
  onCup: (patch: Partial<Pick<CupSettings, "qualifiers" | "length">>) => void;
  onTeams: (teams: number) => void;
  onRegular?: (format: LeaguePhase["format"]) => void;
}) {
  const regular = phases.find((phase) => phase.kind === "regular");
  const knockout = phases.find((phase) => phase.kind === "knockout");
  const available = knockout ? knockout.toMatchday - knockout.fromMatchday + 1 : 0;
  const size = cupSize(direct ? 0 : cup.qualifiers, teams, available);
  const rounds = knockout && size >= 2 ? cupSchedule(size, knockout.fromMatchday, knockout.toMatchday) : [];
  const asked = direct || cup.qualifiers === 0 ? teams : Math.min(cup.qualifiers, teams);
  const suggested = suggestedQualifiers(teams);
  const options: number[] = CUP_SIZES.filter((option) => option <= Math.max(32, teams));
  if (cup.qualifiers !== 0 && !options.includes(cup.qualifiers)) options.push(cup.qualifiers);
  options.sort((left, right) => left - right);
  const pairs = size >= 2 ? firstRoundPairs(size) : [];
  const played = pairs.filter((pair) => pair.away !== null);
  const byes = pairs.filter((pair) => pair.away === null).map((pair) => pair.home).sort((left, right) => left - right);
  const regularDays = regular ? regular.toMatchday - regular.fromMatchday + 1 : 0;

  return (
    <div className="cup-planner">
      {direct ? null : (
        <label>
          Regular season: come si gioca
          <select disabled={disabled} value={regular?.format ?? "classic"} onChange={(event) => onRegular?.(event.target.value === "h2h" ? "h2h" : "classic")}>
            <option value="classic">Tutti contro tutti</option>
            <option value="h2h">1 contro 1</option>
          </select>
        </label>
      )}
      <Stepper label={seats ? "Posti della lega" : "Squadre previste"} step={1} min={2} max={MAX_CUP_TEAMS} disabled={disabled} value={teams} onChange={(next) => onTeams(Math.trunc(next))} />
      {direct ? null : (
        <label>
          Chi va in coppa
          <select disabled={disabled} value={cup.qualifiers} onChange={(event) => onCup({ qualifiers: Number(event.target.value) })}>
            {options.map((option) => (
              <option key={option} value={option}>
                {option === 2 ? "Le prime 2 (solo la finale)" : `Le prime ${option}`}{option === suggested ? " · consigliato" : ""}
              </option>
            ))}
            <option value={0}>Tutte le squadre</option>
          </select>
        </label>
      )}
      <label>
        Durata dei turni
        <select disabled={disabled} value={cup.length} onChange={(event) => onCup({ length: event.target.value as CupLength })}>
          {CUP_LENGTHS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </label>

      {direct && knockout && teams > cupCapacity(available) ? (
        <p className="banner" role="alert">
          Dalla giornata {knockout.fromMatchday} il campionato ha posto per {cupCapacity(available)} squadre al massimo: parti prima oppure riduci le squadre.
        </p>
      ) : rounds.length === 0 || !knockout || (!direct && !regular) ? (
        <p className="lg-hint">Per la coppa servono almeno due squadre e due giornate: una di regular season e una di coppa.</p>
      ) : (
        <div className="cup-plan" aria-live="polite">
          <h3>Il tabellone con {teams} squadre</h3>
          <ol>
            {regular && !direct ? (
              <li>
                <strong>Regular season</strong>
                <span>{days([regular.fromMatchday, regular.toMatchday])} · {regularDays} {regularDays === 1 ? "giornata" : "giornate"} di classifica</span>
              </li>
            ) : null}
            {rounds.map((matchdays, index) => {
              const matches = index === 0 ? played.length : 2 ** (rounds.length - index - 1);
              return (
                <li key={matchdays[0]}>
                  <strong>{cupRoundName(index, size)}</strong>
                  <span>{days(matchdays)} · {matches} {matches === 1 ? "sfida" : "sfide"}{matchdays.length > 1 ? ", si sommano i punti" : ""}</span>
                  {index === 0 && !direct && played.length <= SPELL_OUT ? (
                    <small>{played.map((pair) => `${place(pair.home)}–${place(pair.away as number)}`).join(" · ")}</small>
                  ) : null}
                  {index === 0 && byes.length > 0 ? (
                    <small>{skipping(byes, direct)}</small>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <p className="lg-hint">
            {direct
              ? `Gli accoppiamenti si sorteggiano da soli alla chiusura delle formazioni della giornata ${knockout.fromMatchday}. Passa chi fa più fantapunti nel turno.`
              : `${size} squadre in coppa. Passa chi fa più fantapunti nel turno; a parità, chi era meglio in classifica.`}
          </p>
          {direct ? (
            <p className="lg-hint">
              La lega finisce con la finale, alla giornata {knockout.toMatchday}. Se le squadre saranno di più o di meno, la finale si sposta da sola.
            </p>
          ) : null}
          {direct && knockout.toMatchday - knockout.fromMatchday + 1 < cupDaysFor(teams, cup.length) ? (
            <p className="banner">Le giornate rimaste non bastano per la durata scelta: alcuni turni saranno più corti.</p>
          ) : null}
          {!direct && cup.qualifiers > teams ? <p className="lg-hint">Con meno di {cup.qualifiers} squadre vanno in coppa tutte; le giornate che avanzano allungano gli ultimi turni.</p> : null}
          {!direct && size < asked ? <p className="banner">Le giornate non bastano: in coppa entrano le prime {size}.</p> : null}
          {!direct && regularDays < 5 ? <p className="banner">La regular season dura solo {regularDays} {regularDays === 1 ? "giornata" : "giornate"}: meglio meno squadre in coppa o turni più corti.</p> : null}
        </div>
      )}
    </div>
  );
}
