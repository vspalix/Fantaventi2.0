// I controlli del modulo di registrazione. Senza database: li usano il server e le verifiche.
// Servono username, nome, cognome, email (scritta due volte) e password; il telefono è facoltativo.
import { cleanLanguage, type Language } from "@/lib/i18n/language";
import { moderateText } from "@/lib/moderation";
import { isPublicHandle } from "@/lib/public-name";

export type RegistrationInput = {
  firstName?: string;
  lastName?: string;
  username?: string;
  phone?: string;
  email?: string;
  /** La stessa email scritta di nuovo: un errore di battitura si ferma qui. */
  emailConfirm?: string;
  password?: string;
  /** Il modulo non la chiede; se arriva, deve coincidere. */
  passwordConfirm?: string;
  acceptRules?: boolean;
  /** La lingua scelta nel modulo. */
  language?: string;
};

export type CleanRegistration = {
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string;
  password: string;
  username: string;
  language: Language;
};

function fail(message: string) {
  const error = new Error(message);
  (error as Error & { status: number }).status = 400;
  return error;
}

export function cleanName(value: string | undefined, label: string) {
  const name = value?.trim().replace(/\s+/g, " ") ?? "";
  if (!name) return null;
  if (name.length < 2 || name.length > 40 || !/^[\p{L}][\p{L}'’ -]*$/u.test(name)) {
    throw fail(`${label} deve avere tra 2 e 40 lettere.`);
  }
  return name;
}

export function cleanPhone(value: string | undefined) {
  const raw = value?.trim() ?? "";
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "");
  const numeric = digits.replace(/\D/g, "");
  if (numeric.length < 8 || numeric.length > 15 || !/^\+?\d+$/.test(digits)) {
    throw fail("Il numero di telefono non è valido: correggilo oppure lascia il campo vuoto.");
  }
  return digits.startsWith("+") ? digits : numeric;
}

function cleanEmail(value: string | undefined) {
  const email = value?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    throw fail("Inserisci un'email valida.");
  }
  return email;
}

export function cleanRegistration(input: RegistrationInput): CleanRegistration {
  const username = (input.username ?? "").trim();
  if (!isPublicHandle(username)) throw fail("Lo username deve avere da 3 a 20 lettere, numeri, punti, trattini o underscore.");
  const rejected = moderateText(username);
  if (rejected) throw fail(rejected);
  const email = cleanEmail(input.email);
  if (!input.emailConfirm?.trim()) throw fail("Ripeti l'email nel secondo campo.");
  if (input.emailConfirm.trim().toLowerCase() !== email) throw fail("Le due email non coincidono.");
  const password = input.password ?? "";
  if (password.length < 8 || password.length > 72) throw fail("La password deve avere almeno 8 caratteri.");
  if (input.passwordConfirm !== undefined && input.passwordConfirm !== password) throw fail("Le due password non coincidono.");
  const firstName = cleanName(input.firstName, "Il nome");
  const lastName = cleanName(input.lastName, "Il cognome");
  if (!firstName || !lastName) throw fail("Scrivi nome e cognome.");
  const phone = cleanPhone(input.phone);
  if (input.acceptRules !== true) throw fail("Per registrarti accetta la privacy e il regolamento.");
  return { firstName, lastName, phone, email, password, username, language: cleanLanguage(input.language) ?? "it" };
}
