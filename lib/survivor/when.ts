// «alle 20:44 di oggi / domani / venerdì»: fino a quando si può cambiare la scelta.
const ZONE = "Europe/Rome";
const HOUR = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: ZONE });
const WEEKDAY = new Intl.DateTimeFormat("it-IT", { weekday: "long", timeZone: ZONE });
const FULL = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: ZONE });
const DATE = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: ZONE });

/** Il giorno del calendario italiano, come numero: due orari dello stesso giorno danno lo stesso. */
const dayNumber = (time: number) => Date.parse(`${DATE.format(time)}T00:00:00Z`) / 86_400_000;

export function untilText(deadline: number, now: number) {
  const days = dayNumber(deadline) - dayNumber(now);
  // Oltre sei giorni il solo nome del giorno confonderebbe con quello di questa settimana.
  const day = days === 0 ? "oggi" : days === 1 ? "domani" : days < 7 ? WEEKDAY.format(deadline) : FULL.format(deadline);
  return `alle ${HOUR.format(deadline)} di ${day}`;
}
