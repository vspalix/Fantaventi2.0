import type { Board, RosterPerson } from "./board";

export type Player = {
  playerId: string;
  name: string;
  mine: boolean;
  /** Percorsi ancora vivi. */
  alive: number;
  paths: { id: string; label: string; alive: boolean }[];
};

/** Dai percorsi alle persone: io per primo, poi chi è ancora in gioco, in ordine di nome. */
export function playersOf(roster: Board["roster"]): Player[] {
  const people = new Map<string, Player>();
  const add = (path: RosterPerson, alive: boolean) => {
    const person = people.get(path.playerId) ?? { playerId: path.playerId, name: path.name, mine: path.mine, alive: 0, paths: [] };
    if (alive) person.alive += 1;
    person.paths.push({ id: path.id, label: path.label ? path.label.replace(/^P/, "Percorso ") : "Percorso 1", alive });
    people.set(path.playerId, person);
  };
  for (const path of roster.alive) add(path, true);
  for (const path of roster.out) add(path, false);
  for (const person of people.values()) person.paths.sort((left, right) => left.label.localeCompare(right.label, "it"));
  return [...people.values()].sort((left, right) =>
    Number(right.mine) - Number(left.mine)
    || Number(right.alive > 0) - Number(left.alive > 0)
    || left.name.localeCompare(right.name, "it"));
}
