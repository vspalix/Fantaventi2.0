"use client";

import { TeamBadge } from "@/components/TeamBadge";
import { LegendBox } from "@/components/scores/LegendBox";
import { ScoreIcon } from "@/components/scores/ScoreIcons";
import { type CompactPlayer, type LineBonuses, type LineEvent, type LineMark } from "@/lib/lineups/compact-sheet";
import type { PlayerRole } from "@/lib/types";

export type { CompactPlayer, LineBonuses, LineEvent } from "@/lib/lineups/compact-sheet";
export { compactFromAudit, eventsFromAudit } from "@/lib/lineups/compact-sheet";

const ROLE: Record<PlayerRole, string> = { GK: "P", DEF: "D", MID: "C", FWD: "A" };
const ROLE_NAME: Record<PlayerRole, string> = {
  GK: "Portieri",
  DEF: "Difensori",
  MID: "Centrocampisti",
  FWD: "Attaccanti",
};

const EVENT_LABEL: Record<LineEvent, string> = {
  goal: "Gol",
  penalty: "Rigore segnato",
  assist: "Assist",
  yellow: "Ammonizione",
  red: "Espulsione",
  own: "Autogol",
  miss: "Rigore sbagliato",
  save: "Rigore parato",
  conceded: "Gol subito",
  clean: "Porta inviolata",
  double: "Malus capitano raddoppiato",
  political: "6 politico",
};

/** Come nel dettaglio dei Risultati: «6», «6,5». */
function voteText(value: number | null, empty: string) {
  if (value == null) return empty;
  return value.toLocaleString("it-IT", { maximumFractionDigits: 2 });
}

function signed(value: number) {
  const text = value.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  return value > 0 ? `+${text}` : text;
}

function eventLabel(kind: LineEvent, count: number) {
  const name = EVENT_LABEL[kind];
  return count > 1 ? `${count} ${name.toLowerCase()}` : name;
}

/** Le icone di bonus e malus, le stesse del dettaglio di una giornata calcolata. */
export function EventMarks({ events }: { events: CompactPlayer["events"] }) {
  if (events.length === 0) return null;
  return (
    <span className="xi-events">
      {events.map(({ kind, count }) => (
        <span className={`xi-badge ${kind}`} key={kind} title={eventLabel(kind, count)} aria-label={eventLabel(kind, count)}>
          <ScoreIcon kind={kind} />
          {count > 1 ? <b>{count}</b> : null}
        </span>
      ))}
    </span>
  );
}

/** Quanto vale una voce: «+3», «−0,5», «0». */
function unitText(value: number) {
  const text = Math.abs(value).toLocaleString("it-IT", { maximumFractionDigits: 2 });
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : "0";
}

/** Sul telefono non c'è il suggerimento al passaggio: sotto la formazione ogni icona dice cosa vale. */
export function EventLegend({ events }: { events: LineMark[] }) {
  const seen = new Map<LineEvent, string>();
  for (const { kind, unit } of events) {
    const fixed = kind === "double" || kind === "political";
    if (!seen.has(kind)) seen.set(kind, fixed ? EVENT_LABEL[kind] : `${EVENT_LABEL[kind]} ${unitText(unit)}`);
  }
  if (seen.size === 0) return null;
  return (
    <LegendBox>
      <ul className="xi-legend">
        {[...seen].map(([kind, text]) => (
          <li key={kind}><span className={`xi-badge ${kind}`} aria-hidden="true"><ScoreIcon kind={kind} /></span>{text}</li>
        ))}
      </ul>
    </LegendBox>
  );
}

function Row({ player, empty }: { player: CompactPlayer; empty: string }) {
  return (
    <div className="xi-row" data-out={!player.played} data-in={player.entered}>
      <span className={`role-pip ${player.role}`}>{ROLE[player.role]}</span>
      <span className="xi-who">
        <TeamBadge teamName={player.club || player.name} />
        <strong>{player.name}</strong>
        {player.captain ? <span className="td-captain" title="Capitano" aria-label="Capitano">C</span> : null}
        {player.vice ? <span className="td-captain td-vice" title="Vice capitano" aria-label="Vice capitano">V</span> : null}
        {player.entered ? <em className="xi-in">IN</em> : null}
        <EventMarks events={player.events} />
      </span>
      <span className="xi-vote">{voteText(player.vote, player.emptyText ?? empty)}</span>
      {/* Con il voto ma senza fantavoto (panchina non entrata) non si scrive «S.V.». */}
      <span className="xi-fanta">{voteText(player.fanta, player.vote != null ? "—" : player.emptyText ?? empty)}</span>
    </div>
  );
}

function BonusBar({ bonuses }: { bonuses: LineBonuses }) {
  return (
    <div className="xi-bonus">
      <span>Fair Play<strong>{signed(bonuses.fairPlay)}</strong></span>
      <span>Bonus capitano<strong>{signed(bonuses.captain)}</strong></span>
      <span>Modificatore difesa<strong>{bonuses.defenseOn ? signed(bonuses.defense) : "Spento"}</strong></span>
      {bonuses.correction ? <span>Correzione admin<strong>{signed(bonuses.correction)}</strong></span> : null}
    </div>
  );
}

export function CompactLineup({
  starters,
  bench,
  empty = "S.V.",
  bonuses,
}: {
  starters: CompactPlayer[];
  bench: CompactPlayer[];
  empty?: string;
  bonuses?: LineBonuses | null;
}) {
  const roles = (["GK", "DEF", "MID", "FWD"] as const)
    .map((role) => ({ role, players: starters.filter((player) => player.role === role) }))
    .filter((group) => group.players.length > 0);
  return (
    <div className="xi-sheet">
      <div className="xi-row xi-labels" aria-hidden="true">
        <span />
        <span />
        <span>Voto</span>
        <span>FV</span>
      </div>
      <p className="xi-head">Titolari</p>
      {roles.length === 0 ? <p className="small muted">Nessun titolare.</p> : roles.map((group) => (
        <div key={group.role}>
          <p className="xi-role">{ROLE_NAME[group.role]}</p>
          {group.players.map((player) => <Row key={player.id} player={player} empty={empty} />)}
        </div>
      ))}
      <p className="xi-head">Panchina</p>
      {bench.length === 0 ? <p className="small muted">Panchina vuota.</p> : bench.map((player) => (
        <Row key={player.id} player={player} empty={empty} />
      ))}
      {bonuses ? <BonusBar bonuses={bonuses} /> : null}
      <EventLegend events={[...starters, ...bench].flatMap((player) => player.events)} />
    </div>
  );
}
