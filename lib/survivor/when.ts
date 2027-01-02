// «alle 20:44 di oggi / domani / venerdì»: fino a quando si può cambiare la scelta.
import { romeDate } from "@/lib/i18n/dates";
import type { Language } from "@/lib/i18n/language";

const DATE = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Rome" });

/** Il giorno del calendario italiano, come numero: due orari dello stesso giorno danno lo stesso. */
const dayNumber = (time: number) => Date.parse(`${DATE.format(time)}T00:00:00Z`) / 86_400_000;

/** In italiano «alle 20:44 di oggi», in inglese «20:44 today (Italian time)». */
export function untilText(deadline: number, now: number, language: Language = "it") {
  const days = dayNumber(deadline) - dayNumber(now);
  const hour = romeDate(language, { hour: "2-digit", minute: "2-digit" }, deadline);
  // Oltre sei giorni il solo nome del giorno confonderebbe con quello di questa settimana.
  const date = romeDate(language, days < 7 ? { weekday: "long" } : { weekday: "long", day: "numeric", month: "long" }, deadline);
  if (language === "en") return `${hour} ${days === 0 ? "today" : days === 1 ? "tomorrow" : `on ${date}`} (Italian time)`;
  return `alle ${hour} di ${days === 0 ? "oggi" : days === 1 ? "domani" : date}`;
}
