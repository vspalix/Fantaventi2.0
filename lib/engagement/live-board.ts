import type { PlayerStat } from "@/lib/engine/calculator";

export type PitchEvent = {
  playerId: string;
  playerName: string;
  teamName: string;
  label: string;
};

export type BadgeAward = {
  kind: "pollo" | "re_bonus" | "rigorista";
  teamId: string;
  teamName: string;
  title: string;
  detail: string;
};

const EVENT_WEIGHT: Record<string, number> = {
  gol: 1,
  "rigore segnato": 2,
  assist: 3,
  "rigore parato": 4,
  "rigore sbagliato": 5,
  autogol: 6,
  ammonizione: 7,
  espulsione: 8,
};

export function pitchEvents(rows: { playerId: string; playerName: string; teamName: string; stat: PlayerStat }[]): PitchEvent[] {
  const events: (PitchEvent & { weight: number })[] = [];
  for (const row of rows) {
    const push = (count: number, label: string) => {
      if (count <= 0) return;
      events.push({
        playerId: row.playerId,
        playerName: row.playerName,
        teamName: row.teamName,
        label: count > 1 ? `${count} ${label}` : label,
        weight: EVENT_WEIGHT[label] ?? 9,
      });
    };
    push(row.stat.goals ?? 0, "gol");
    push(row.stat.penaltiesScored ?? 0, "rigore segnato");
    push(row.stat.assists ?? 0, "assist");
    push(row.stat.penaltiesSaved ?? 0, "rigore parato");
    push(row.stat.penaltiesMissed ?? 0, "rigore sbagliato");
    push(row.stat.ownGoals ?? 0, "autogol");
    push(row.stat.yellowCards ?? 0, "ammonizione");
    push(row.stat.redCards ?? 0, "espulsione");
  }
  return events
    .sort((left, right) => left.weight - right.weight || left.playerName.localeCompare(right.playerName, "it"))
    .map(({ weight: _weight, ...event }) => event);
}

/** Cosa merita l'avviso «Bonus in campo»: autogol, cartellini e rigori sbagliati no. */
const BONUS_LABELS = new Set(["gol", "rigore segnato", "assist", "rigore parato"]);

export function isBonusEvent(label: string) {
  return BONUS_LABELS.has(label.replace(/^\d+ /, ""));
}

export type BonusAlert = {
  /** Una chiave per ogni bonus: se sono tutti già segnati l'avviso non riparte. */
  keys: string[];
  userId: string;
  playerId: string;
  playerName: string;
  /** Tutti i bonus del calciatore, per esempio «gol e assist». */
  label: string;
};

const LIST = new Intl.ListFormat("it-IT", { style: "long", type: "conjunction" });

/**
 * Un avviso per persona e calciatore, con tutti i suoi bonus insieme: chi lo ha titolare
 * in più squadre ne riceve uno solo.
 */
export function bonusAlerts(gameweekId: string, lineups: { userId: string; events: PitchEvent[] }[]): BonusAlert[] {
  const found = new Map<string, { userId: string; playerId: string; playerName: string; labels: Set<string> }>();
  for (const { userId, events } of lineups) {
    for (const event of events) {
      const owner = `${userId}:${event.playerId}`;
      const entry = found.get(owner) ?? { userId, playerId: event.playerId, playerName: event.playerName, labels: new Set<string>() };
      entry.labels.add(event.label);
      found.set(owner, entry);
    }
  }
  return [...found.values()].map(({ labels, ...entry }) => ({
    ...entry,
    keys: [...labels].map((label) => `bonus:${gameweekId}:${entry.userId}:${entry.playerId}:${label}`),
    label: LIST.format(labels),
  }));
}

export function heavyMalus(stat: PlayerStat) {
  return (stat.penaltiesMissed ?? 0) * 3 + (stat.redCards ?? 0) + (stat.ownGoals ?? 0) * 2;
}

export function bonusWeight(stat: PlayerStat) {
  return (stat.goals ?? 0) * 3
    + (stat.assists ?? 0)
    + (stat.penaltiesScored ?? 0) * 3
    + (stat.penaltiesSaved ?? 0) * 3;
}

export function awardBadges(rows: { teamId: string; teamName: string; benchBonus: number; bonus: number; heavy: number }[]): BadgeAward[] {
  const best = (pick: (row: { teamId: string; teamName: string; benchBonus: number; bonus: number; heavy: number }) => number) => {
    const ranked = [...rows].filter((row) => pick(row) > 0).sort((left, right) => (
      pick(right) - pick(left) || left.teamName.localeCompare(right.teamName, "it")
    ));
    return ranked[0] ?? null;
  };
  const pollo = best((row) => row.benchBonus);
  const re = best((row) => row.bonus);
  const rigorista = best((row) => row.heavy);
  const awards: BadgeAward[] = [];
  if (pollo) {
    awards.push({
      kind: "pollo",
      teamId: pollo.teamId,
      teamName: pollo.teamName,
      title: "Il Pollo della Settimana",
      detail: `${pollo.teamName} ha lasciato in panchina ${pollo.benchBonus} punti di bonus.`,
    });
  }
  if (re) {
    awards.push({
      kind: "re_bonus",
      teamId: re.teamId,
      teamName: re.teamName,
      title: "Il Re dei Bonus",
      detail: `${re.teamName} ha raccolto ${re.bonus} punti di bonus in campo.`,
    });
  }
  if (rigorista) {
    awards.push({
      kind: "rigorista",
      teamId: rigorista.teamId,
      teamName: rigorista.teamName,
      title: "Il Rigorista Maledetto",
      detail: `${rigorista.teamName} ha subito il malus più pesante della giornata.`,
    });
  }
  return awards;
}
