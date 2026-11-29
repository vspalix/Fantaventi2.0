import { SERIE_A_CLUBS } from "@/lib/club-colors";
import type { ExternalAvailability } from "@/lib/availability-providers/types";

export type KnownPlayer = {
  id: string;
  fullName: string;
  clubCode: string;
  clubName: string;
};

export type AvailabilityAlias = {
  name: string;
  club: string;
  playerId: string;
};

export function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function surname(name: string) {
  const parts = fold(name).split(" ").filter(Boolean);
  return parts.at(-1) ?? "";
}

/** Nel listone gli omonimi hanno l'iniziale in coda: «Davis K.», «Pellegrini Lo.». */
function splitInitial(name: string) {
  const found = /^(.*\S)\s+(\p{L}{1,3})\.$/u.exec(name.normalize("NFC").trim());
  return found ? { base: found[1], initial: fold(found[2]) } : { base: name, initial: "" };
}

export function resolveClub(label: string) {
  const folded = fold(label);
  if (!folded) return null;
  const exact = SERIE_A_CLUBS.find((club) => fold(club.name) === folded || fold(club.code) === folded || fold(club.short) === folded);
  if (exact) return exact.code;
  const names = [...SERIE_A_CLUBS].sort((left, right) => right.name.length - left.name.length);
  return names.find((club) => folded.includes(fold(club.name)))?.code ?? null;
}

export function matchAvailability(
  rows: ExternalAvailability[],
  known: KnownPlayer[],
  aliases: AvailabilityAlias[],
) {
  const matched: { playerId: string; row: ExternalAvailability }[] = [];
  const unmatched: ExternalAvailability[] = [];
  for (const row of rows) {
    const club = resolveClub(row.club);
    const alias = aliases.find((item) => fold(item.name) === fold(row.name) && resolveClub(item.club) === club);
    if (alias && known.some((player) => player.id === alias.playerId)) {
      matched.push({ playerId: alias.playerId, row });
      continue;
    }
    const found = findBySurname(row.name, club, known) ?? findInClub(row.name, club, known);
    if (found) {
      matched.push({ playerId: found.id, row });
    } else {
      unmatched.push(row);
    }
  }
  return { matched, unmatched };
}

/** Il calciatore solo se il cognome ne indica uno e uno soltanto. */
function findBySurname(name: string, club: string | null, known: KnownPlayer[]) {
  const wanted = splitInitial(name);
  const last = surname(wanted.base);
  const sameSurname = wanted.initial ? [] : known.filter((player) => surname(player.fullName) === last);
  const hits = sameSurname.filter((player) => !club || player.clubCode === club);
  if (hits.length > 0) return hits.length === 1 ? hits[0] : null;
  // «Davis» è «Davis K.», ma solo dentro il suo club: due candidati restano da scegliere a mano.
  if (club) {
    const shortened = known.filter((player) => {
      const listed = splitInitial(player.fullName);
      return player.clubCode === club
        && listed.initial !== ""
        && surname(listed.base) === last
        && (listed.initial.startsWith(wanted.initial) || wanted.initial.startsWith(listed.initial));
    });
    if (shortened.length > 0) return shortened.length === 1 ? shortened[0] : null;
  }
  // Nessuno in quel club: vale il cognome unico in tutto il listone.
  return sameSurname.length === 1 ? sameSurname[0] : null;
}

type NameKey = { words: string[]; compact: string; initials: string[] };

/** Nome in parole intere + iniziali: «K. Taylor», «Taylor K.», «Di Marco», «Dimarco». */
function nameKey(name: string): NameKey {
  const words: string[] = [];
  const initials: string[] = [];
  for (const part of name.normalize("NFC").split(/\s+/).filter(Boolean)) {
    const folded = fold(part);
    if (!folded) continue;
    if (/^\p{L}{1,3}\.$/u.test(part) || folded.length === 1) initials.push(folded);
    else words.push(...folded.split(" "));
  }
  return { words, compact: words.join(""), initials };
}

function nearlyEqual(left: string, right: string) {
  if (left === right) return true;
  if (Math.min(left.length, right.length) < 5 || Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  while (i < left.length && i < right.length && left[i] === right[i]) i += 1;
  const rest = (value: string) => value.slice(i);
  return rest(left).slice(1) === rest(right).slice(1) || rest(left).slice(1) === rest(right) || rest(left) === rest(right).slice(1);
}

function sameName(wanted: NameKey, listed: NameKey) {
  if (!wanted.compact || !listed.compact) return false;
  for (const initial of wanted.initials) {
    if (listed.initials.length > 0 && !listed.initials.some((item) => item.startsWith(initial) || initial.startsWith(item))) return false;
  }
  if (wanted.compact === listed.compact) return true;
  const [short, long] = wanted.words.length <= listed.words.length ? [wanted, listed] : [listed, wanted];
  if (short.words.every((word) => long.words.includes(word))) return true;
  return nearlyEqual(wanted.compact, listed.compact);
}

/** Secondo giro, solo dentro il club: ordine dei nomi, iniziali davanti, spazi, un refuso. Un solo candidato, sennò resta a mano. */
function findInClub(name: string, club: string | null, known: KnownPlayer[]) {
  if (!club) return null;
  const wanted = nameKey(name);
  const hits = known.filter((player) => player.clubCode === club && sameName(wanted, nameKey(player.fullName)));
  return hits.length === 1 ? hits[0] : null;
}
