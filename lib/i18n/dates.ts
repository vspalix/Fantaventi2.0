// Date e orari nella lingua di chi legge, sempre sull'ora italiana. In inglese lo si dice: chi è all'estero ha un altro orologio.
import type { Language } from "@/lib/i18n/language";

const ZONE = "Europe/Rome";
const formats = new Map<string, Intl.DateTimeFormat>();

export function romeDate(language: Language, options: Intl.DateTimeFormatOptions, time: number | Date) {
  const key = `${language}${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(language === "en" ? "en-GB" : "it-IT", { ...options, timeZone: ZONE });
    formats.set(key, format);
  }
  return format.format(time);
}

/** Una scadenza per esteso: «venerdì 15 gennaio alle ore 18:30», «Friday 15 January at 18:30 (Italian time)». */
export function deadlineText(language: Language, time: number) {
  const text = romeDate(language, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }, time);
  return language === "en" ? `${text} (Italian time)` : text;
}
