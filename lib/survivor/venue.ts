// Locali col QR: codice, indirizzo da stampare e cookie che ricorda la scansione. Senza database.
import { codeKey } from "./invite";

export const VENUE_COOKIE = "fv-venue";
export const VENUE_MAX_AGE = 60 * 60 * 24 * 30;

export function cleanVenueCode(raw: string | null | undefined) {
  const code = codeKey(raw);
  return code.length >= 4 && code.length <= 20 ? code : null;
}

export function venueHref(code: string) {
  return `/qr/${code}`;
}

/** Dopo l'accesso si torna solo a un indirizzo di questa forma, mai altrove. */
export function safeVenuePath(raw: string | null | undefined) {
  return raw && /^\/qr\/[A-Z0-9]{4,20}$/.test(raw) ? raw : null;
}

/** Il codice nasce dal nome del locale; se è già preso si aggiunge un numero. */
export function venueCodeFrom(name: string, taken: readonly string[]) {
  const letters = codeKey(name).slice(0, 16);
  const stem = letters.length >= 4 ? letters : `BAR${letters}`;
  const used = new Set(taken.map(codeKey));
  if (stem.length >= 4 && !used.has(stem)) return stem;
  let number = 2;
  while (used.has(`${stem}${number}`)) number += 1;
  return `${stem}${number}`;
}
