import type { PlayerRole } from "@/lib/types";

export type FormationId = "3-4-3" | "3-5-2" | "4-3-3" | "4-4-2" | "4-5-1" | "5-3-2" | "5-4-1";

export type Formation = {
  id: FormationId;
  def: number;
  mid: number;
  fwd: number;
};

export const FORMATIONS: Formation[] = [
  { id: "3-4-3", def: 3, mid: 4, fwd: 3 },
  { id: "3-5-2", def: 3, mid: 5, fwd: 2 },
  { id: "4-3-3", def: 4, mid: 3, fwd: 3 },
  { id: "4-4-2", def: 4, mid: 4, fwd: 2 },
  { id: "4-5-1", def: 4, mid: 5, fwd: 1 },
  { id: "5-3-2", def: 5, mid: 3, fwd: 2 },
  { id: "5-4-1", def: 5, mid: 4, fwd: 1 },
];

const DEFAULT_FORMATION = FORMATIONS[2];

export type RoleCounts = Record<PlayerRole, number>;

type RosterPlayer = { id: string; role: PlayerRole };

export function formationById(id: FormationId) {
  return FORMATIONS.find((formation) => formation.id === id) ?? DEFAULT_FORMATION;
}

export function roleCap(formation: Formation, role: PlayerRole) {
  if (role === "GK") return 1;
  if (role === "DEF") return formation.def;
  if (role === "MID") return formation.mid;
  return formation.fwd;
}

export function countRoles(roster: RosterPlayer[], playerIds: string[]): RoleCounts {
  const counts: RoleCounts = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  const byId = new Map(roster.map((player) => [player.id, player]));
  for (const playerId of playerIds) {
    const player = byId.get(playerId);
    if (player) counts[player.role] += 1;
  }
  return counts;
}

export function fitsFormation(counts: RoleCounts, formation: Formation) {
  return counts.GK <= 1
    && counts.DEF <= formation.def
    && counts.MID <= formation.mid
    && counts.FWD <= formation.fwd;
}

export function inferFormation(counts: RoleCounts): Formation {
  const used = counts.GK + counts.DEF + counts.MID + counts.FWD;
  if (used === 0) return DEFAULT_FORMATION;
  const fitting = FORMATIONS.filter((formation) => fitsFormation(counts, formation));
  if (fitting.length === 0) return DEFAULT_FORMATION;
  return [...fitting].sort((left, right) => {
    const spareLeft = roleCap(left, "DEF") + roleCap(left, "MID") + roleCap(left, "FWD")
      - counts.DEF - counts.MID - counts.FWD;
    const spareRight = roleCap(right, "DEF") + roleCap(right, "MID") + roleCap(right, "FWD")
      - counts.DEF - counts.MID - counts.FWD;
    return spareLeft - spareRight || left.id.localeCompare(right.id);
  })[0];
}

export function trimToFormation(roster: RosterPlayer[], playerIds: string[], formation: Formation) {
  const used: RoleCounts = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  const byId = new Map(roster.map((player) => [player.id, player]));
  return playerIds.filter((playerId) => {
    const player = byId.get(playerId);
    if (!player) return false;
    if (used[player.role] >= roleCap(formation, player.role)) return false;
    used[player.role] += 1;
    return true;
  });
}

/**
 * «Schiera per me»: chi è già in campo resta, i posti vuoti vanno ai migliori secondo `score`
 * (più alto è meglio), capitano e vice mancanti ai due più alti. Il modulo scelto resta, a meno
 * che la rosa non permetta di riempirlo: allora si passa a quello che schiera più calciatori.
 * A campo vuoto la panchina è ordinata per ruolo, dal migliore; altrimenti resta com'era.
 */
export function suggestLineup(
  roster: RosterPlayer[],
  current: CarriedLineup,
  formationId: FormationId,
  score: (playerId: string) => number,
) {
  const roleOf = new Map(roster.map((player) => [player.id, player.role]));
  const kept = [...new Set(current.playerIds)].filter((id) => roleOf.has(id));
  const ranked = roster
    .map((player) => player.id)
    .sort((left, right) => score(right) - score(left) || left.localeCompare(right));
  const attempt = (formation: Formation) => {
    const used: RoleCounts = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    const starters: string[] = [];
    for (const id of [...kept, ...ranked]) {
      const role = roleOf.get(id) as PlayerRole;
      if (starters.includes(id) || starters.length >= 11 || used[role] >= roleCap(formation, role)) continue;
      used[role] += 1;
      starters.push(id);
    }
    return {
      formation,
      starters,
      kept: kept.filter((id) => starters.includes(id)).length,
      total: starters.reduce((sum, id) => sum + score(id), 0),
    };
  };
  const chosen = attempt(formationById(formationId));
  const best = chosen.starters.length >= 11 && chosen.kept === kept.length
    ? chosen
    : FORMATIONS.map(attempt).sort((left, right) => (
      right.starters.length - left.starters.length
      || right.kept - left.kept
      || Number(right.formation.id === formationId) - Number(left.formation.id === formationId)
      || right.total - left.total
    ))[0];
  if (best.starters.length === 0) return null;
  const onPitch = new Set(best.starters);
  const order: Record<PlayerRole, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const waiting = ranked
    .filter((id) => !onPitch.has(id))
    .sort((left, right) => order[roleOf.get(left) as PlayerRole] - order[roleOf.get(right) as PlayerRole]);
  const before = current.benchIds.filter((id) => roleOf.has(id) && !onPitch.has(id));
  const benchIds = kept.length === 0 ? waiting : [...before, ...waiting.filter((id) => !before.includes(id))];
  const byScore = [...best.starters].sort((left, right) => score(right) - score(left) || left.localeCompare(right));
  const keptCaptain = current.captainId && onPitch.has(current.captainId) ? current.captainId : null;
  const keptVice = current.viceId && onPitch.has(current.viceId) && current.viceId !== keptCaptain ? current.viceId : null;
  // Il portiere porta la fascia solo se non c'è nessun altro.
  const armed = [...byScore.filter((id) => roleOf.get(id) !== "GK"), ...byScore.filter((id) => roleOf.get(id) === "GK")];
  const captainId = keptCaptain ?? armed.find((id) => id !== keptVice) ?? null;
  const viceId = keptVice ?? armed.find((id) => id !== captainId) ?? null;
  return { formationId: best.formation.id, playerIds: best.starters, benchIds, captainId, viceId };
}

export function autoLineup(roster: RosterPlayer[]) {
  const byRole: Record<PlayerRole, RosterPlayer[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  const ordered = [...roster].sort((left, right) => left.id.localeCompare(right.id));
  for (const player of ordered) byRole[player.role].push(player);

  const score = (formation: Formation) =>
    Math.min(byRole.GK.length, 1)
    + Math.min(byRole.DEF.length, formation.def)
    + Math.min(byRole.MID.length, formation.mid)
    + Math.min(byRole.FWD.length, formation.fwd);

  const formation = [...FORMATIONS].sort((left, right) => {
    const delta = score(right) - score(left);
    if (delta !== 0) return delta;
    if (left.id === DEFAULT_FORMATION.id) return -1;
    if (right.id === DEFAULT_FORMATION.id) return 1;
    return left.id.localeCompare(right.id);
  })[0];

  if (!formation || score(formation) === 0) return null;

  const starters = [
    ...byRole.GK.slice(0, 1),
    ...byRole.DEF.slice(0, formation.def),
    ...byRole.MID.slice(0, formation.mid),
    ...byRole.FWD.slice(0, formation.fwd),
  ];
  const playerIds = starters.map((player) => player.id);
  const onPitch = new Set(playerIds);
  const benchIds = (["GK", "DEF", "MID", "FWD"] as PlayerRole[])
    .flatMap((role) => byRole[role])
    .map((player) => player.id)
    .filter((playerId) => !onPitch.has(playerId));

  return {
    formationId: formation.id,
    playerIds,
    benchIds,
    captainId: playerIds[0] ?? null,
    viceId: playerIds.length > 1 ? playerIds[1] ?? null : null,
  };
}

/**
 * La formazione d'ufficio di chi non ne ha ancora una: tutto in ordine alfabetico, modulo 3-4-3
 * (o il più vicino che la rosa permette), capitano il primo attaccante e vice il secondo.
 */
export function alphabeticalOfficeLineup(roster: { id: string; role: PlayerRole; name: string }[]) {
  const byName = (left: { id: string; name: string }, right: { id: string; name: string }) =>
    left.name.localeCompare(right.name, "it", { sensitivity: "base" }) || left.id.localeCompare(right.id);
  const byRole: Record<PlayerRole, { id: string; role: PlayerRole; name: string }[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const player of [...roster].sort(byName)) byRole[player.role].push(player);
  const score = (formation: Formation) =>
    Math.min(byRole.GK.length, 1)
    + Math.min(byRole.DEF.length, formation.def)
    + Math.min(byRole.MID.length, formation.mid)
    + Math.min(byRole.FWD.length, formation.fwd);
  const formation = [...FORMATIONS].sort((left, right) => {
    const delta = score(right) - score(left);
    if (delta !== 0) return delta;
    if (left.id === "3-4-3") return -1;
    if (right.id === "3-4-3") return 1;
    return left.id.localeCompare(right.id);
  })[0];
  if (!formation || score(formation) === 0) return null;
  const starters = [
    ...byRole.GK.slice(0, 1),
    ...byRole.DEF.slice(0, formation.def),
    ...byRole.MID.slice(0, formation.mid),
    ...byRole.FWD.slice(0, formation.fwd),
  ].sort(byName);
  const onPitch = new Set(starters.map((player) => player.id));
  const bench = roster.filter((player) => !onPitch.has(player.id)).sort(byName);
  return {
    formationId: formation.id,
    starterIds: starters.map((player) => player.id),
    benchIds: bench.map((player) => player.id),
    captainId: armOrder(starters)[0]?.id ?? null,
    viceId: armOrder(starters)[1]?.id ?? null,
  };
}

/** A chi tocca la fascia se non la decide nessuno: prima gli attaccanti, il portiere per ultimo. */
function armOrder<Player extends { role: PlayerRole }>(starters: Player[]) {
  const rank: Record<PlayerRole, number> = { FWD: 0, MID: 1, DEF: 2, GK: 3 };
  return [...starters].sort((left, right) => rank[left.role] - rank[right.role]);
}

export type CarriedLineup = {
  playerIds: string[];
  benchIds: string[];
  captainId: string | null;
  viceId: string | null;
};

/**
 * L'ultima formazione riportata sulla rosa di oggi. Chi non è più in rosa esce,
 * il nuovo acquisto prende il suo posto (se il ruolo lo permette) oppure va in panchina,
 * e il risultato è sempre un modulo ammesso con ogni calciatore della rosa una volta sola.
 * Capitano e vice restano; se uno è uscito dalla rosa, la fascia passa al nuovo acquisto
 * che ne prende il posto in campo.
 * `formerRoles` serve a sapere che ruolo aveva chi è uscito.
 */
export function carryLineup(
  roster: RosterPlayer[],
  previous: CarriedLineup,
  formerRoles: ReadonlyMap<string, PlayerRole> = new Map(),
): CarriedLineup | null {
  const roleOf = new Map(roster.map((player) => [player.id, player.role]));
  const before = [...new Set(previous.playerIds)];
  const beforeBench = [...new Set(previous.benchIds)].filter((id) => !before.includes(id));
  if (roleOf.size === 0 || before.length === 0) return null;

  const target = Math.min(before.length, 11);
  const listed = new Set([...before, ...beforeBench]);
  const incoming = [...roleOf.keys()].filter((id) => !listed.has(id)).sort((left, right) => left.localeCompare(right));
  const bench = beforeBench.filter((id) => roleOf.has(id));
  const everyone = [...new Set([...bench, ...incoming, ...before.filter((id) => roleOf.has(id))])];

  const attempt = (formation: Formation) => {
    const used: RoleCounts = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    const taken = new Set<string>();
    const slots: (string | null)[] = Array.from({ length: target }, () => null);
    const fits = (id: string) => {
      const role = roleOf.get(id);
      return Boolean(role) && !taken.has(id) && used[role as PlayerRole] < roleCap(formation, role as PlayerRole);
    };
    const place = (index: number, id: string) => {
      slots[index] = id;
      taken.add(id);
      used[roleOf.get(id) as PlayerRole] += 1;
    };

    let kept = 0;
    before.slice(0, target).forEach((id, index) => {
      if (!fits(id)) return;
      place(index, id);
      kept += 1;
    });
    // Prima il cambio alla pari: il nuovo acquisto, poi la panchina nel suo ordine.
    let sameRole = 0;
    slots.forEach((slot, index) => {
      if (slot) return;
      const wanted = roleOf.get(before[index]) ?? formerRoles.get(before[index]);
      const heir = [...incoming, ...bench].find((id) => roleOf.get(id) === wanted && fits(id));
      if (!heir) return;
      place(index, heir);
      sameRole += 1;
    });
    slots.forEach((slot, index) => {
      if (slot) return;
      const filler = everyone.find((id) => fits(id));
      if (filler) place(index, filler);
    });

    const starters = slots.filter((id): id is string => Boolean(id));
    return { formation, slots, starters, kept, sameRole };
  };

  const survivors = countRoles(roster, before.filter((id) => roleOf.has(id)));
  const usual = inferFormation(survivors).id;
  const best = FORMATIONS.map(attempt).sort((left, right) => (
    right.starters.length - left.starters.length
    || right.kept - left.kept
    || right.sameRole - left.sameRole
    || Number(right.formation.id === usual) - Number(left.formation.id === usual)
  ))[0];
  if (!best || best.starters.length === 0) return null;

  const onPitch = new Set(best.starters);
  const waiting = incoming.filter((id) => !onPitch.has(id));
  const nextBench: string[] = [];
  for (const id of beforeBench) {
    if (roleOf.has(id)) {
      if (!onPitch.has(id)) nextBench.push(id);
      continue;
    }
    // Il posto in panchina di chi è uscito passa al nuovo acquisto.
    const sameRole = waiting.findIndex((candidate) => roleOf.get(candidate) === formerRoles.get(id));
    const [heir] = waiting.splice(Math.max(sameRole, 0), 1);
    if (heir) nextBench.push(heir);
  }
  for (const id of [...before, ...waiting, ...roleOf.keys()]) {
    if (roleOf.has(id) && !onPitch.has(id) && !nextBench.includes(id)) nextBench.push(id);
  }

  const onField = (id: string | null) => (id && onPitch.has(id) ? id : null);
  /** Il nuovo acquisto che ha preso in campo il posto di chi è uscito dalla rosa. */
  const heirOf = (gone: string | null) => {
    if (!gone || roleOf.has(gone)) return null;
    const next = best.slots[before.indexOf(gone)];
    return next && incoming.includes(next) ? next : null;
  };
  const spare = armOrder(best.starters.map((id) => ({ id, role: roleOf.get(id) as PlayerRole }))).map((player) => player.id);
  const captainId = onField(previous.captainId) ?? heirOf(previous.captainId)
    ?? onField(previous.viceId) ?? heirOf(previous.viceId) ?? spare[0];
  const viceId = [onField(previous.viceId), heirOf(previous.viceId), ...spare]
    .find((id): id is string => Boolean(id) && id !== captainId) ?? null;

  return { playerIds: best.starters, benchIds: nextBench, captainId, viceId };
}

export function formationIssue(roster: RosterPlayer[], playerIds: string[]) {
  const unique = [...new Set(playerIds)];
  if (unique.length === 0) return "Schiera 11 titolari.";
  if (unique.length > 11) return "I titolari sono al massimo 11.";
  const known = new Set(roster.map((player) => player.id));
  if (unique.some((playerId) => !known.has(playerId))) return "Ogni titolare deve essere in rosa per questa giornata.";
  const counts = countRoles(roster, unique);
  if (counts.GK > 1) return "In campo ci sta un solo portiere.";
  if (!FORMATIONS.some((formation) => fitsFormation(counts, formation))) {
    return `Modulo ${counts.DEF}-${counts.MID}-${counts.FWD} non ammesso. Scegli 3-4-3, 3-5-2, 4-3-3, 4-4-2, 4-5-1, 5-3-2 o 5-4-1.`;
  }
  if (unique.length === 11 && counts.GK !== 1) return "Con 11 titolari serve un portiere.";
  return null;
}

/** Per salvare una formazione servono 11 titolari: dice quanti ne mancano, oppure `null`. */
export function missingStarters(count: number) {
  const missing = 11 - count;
  if (missing <= 0) return null;
  return missing === 1 ? "manca 1 titolare" : `mancano ${missing} titolari`;
}

/**
 * Perché la formazione inviata da un utente non si può salvare, oppure `null`. Servono
 * 11 titolari in un modulo ammesso, il resto della rosa in panchina, capitano e vice.
 * Le formazioni d'ufficio non passano da qui.
 */
export function lineupSaveIssue(roster: RosterPlayer[], pick: CarriedLineup) {
  const shape = formationIssue(roster, pick.playerIds);
  if (shape) return shape;
  const starters = new Set(pick.playerIds);
  const missing = missingStarters(starters.size);
  if (missing) return `Servono 11 titolari: ${missing}.`;
  const known = new Set(roster.map((player) => player.id));
  if (pick.benchIds.some((playerId) => !known.has(playerId))) return "Ogni panchinaro deve essere in rosa per questa giornata.";
  const bench = new Set(pick.benchIds);
  if (roster.some((player) => !starters.has(player.id) && !bench.has(player.id))) {
    return "Metti in panchina i calciatori che non sono in campo.";
  }
  if (!pick.captainId || !starters.has(pick.captainId)) return "Scegli un capitano tra i titolari.";
  if (!pick.viceId || pick.viceId === pick.captainId || !starters.has(pick.viceId)) return "Scegli un vice diverso dal capitano.";
  return null;
}
