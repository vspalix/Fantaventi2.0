// Il codice invito: nome e cognome di chi invita più un progressivo, per esempio MARIOROSSI-1.
import { COMPETITIONS, type Competition } from "./competition";

/** Per confrontare: contano solo lettere e numeri, così spazi, trattino e minuscole non fanno sbagliare. */
export function codeKey(raw: string | null | undefined) {
  return (raw ?? "").normalize("NFD").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** I codici provvisori (dieci cifre esadecimali a caso) vanno sostituiti. */
export function isReadableCode(code: string) {
  return !/^[0-9A-F]{10}$/i.test(code);
}

/** Il primo progressivo libero. Senza nome e cognome vale lo username. */
export function nextCode(profile: { firstName?: string | null; lastName?: string | null; username?: string | null }, taken: readonly string[]) {
  const stem = (codeKey(`${profile.firstName ?? ""}${profile.lastName ?? ""}`) || codeKey(profile.username) || "AMICO").slice(0, 20);
  const used = new Set(taken.map(codeKey));
  let number = 1;
  while (used.has(`${stem}${number}`)) number += 1;
  return `${stem}-${number}`;
}

/*
 * Il link d'invito porta il codice con sé: resta in un cookie mentre ci si registra,
 * e si ritrova già scritto su «Entra nella competizione».
 */
export const FRIEND_MAX_AGE = 60 * 60 * 24 * 30;

/** Uno per gioco: un codice di Survivor non finisce nel campo di Last Man Standing. */
export function friendCookie(competition: Competition) {
  return `fv-invito-${competition}`;
}

export function cleanLinkCode(raw: string | null | undefined) {
  const code = (raw ?? "").trim().toUpperCase();
  return /^[A-Z0-9-]{4,40}$/.test(code) ? code : null;
}

export function friendHref(competition: Competition, code: string) {
  return `${COMPETITIONS[competition].path}/invito/${encodeURIComponent(code)}`;
}
