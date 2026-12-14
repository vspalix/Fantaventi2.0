// Il codice invito: nome e cognome di chi invita più un progressivo, per esempio MARIOROSSI-1.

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
