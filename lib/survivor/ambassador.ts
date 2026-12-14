// Ambassador: porta iscritti col suo codice, rinuncia ai percorsi in regalo e lo paga
// l'organizzatore fuori dall'app. Conta chi ha la quota segnata «Pagato».
import { codeKey } from "./invite";

export const AMBASSADOR_FEE_EUR = 5;

export type AmbassadorStatus = "pending" | "approved" | "rejected";

export type InvitedPerson = { name: string; paid: boolean };

/** Quello che vede il giocatore. */
export type AmbassadorView = {
  canApply: boolean;
  status: AmbassadorStatus | null;
  code: string | null;
  people: InvitedPerson[];
  /** I dati già scritti nel profilo, per non richiederli da capo. */
  form: { firstName: string; lastName: string; phone: string } | null;
};

/** Il codice scelto: solo lettere e numeri. Null se non va bene. */
export function cleanAmbassadorCode(raw: unknown) {
  const code = codeKey(typeof raw === "string" ? raw : "");
  // Dieci cifre esadecimali sono i codici provvisori, che il gioco sostituisce da solo.
  if (code.length < 4 || code.length > 20 || /^[0-9A-F]{10}$/.test(code)) return null;
  return code;
}
