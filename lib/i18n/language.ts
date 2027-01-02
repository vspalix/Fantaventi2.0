// Le due lingue dell'app. Funzioni pure: le usano il server, le schermate e le verifiche.
// Ogni testo si scrive in coppia, t("italiano", "inglese"): senza l'inglese il programma non si compila.

export type Language = "it" | "en";
export type Translate = <T>(it: T, en: T) => T;

/** La scelta fatta prima di avere un account. */
export const LANGUAGE_COOKIE = "lingua";
/** La scelta salvata nell'account (`user_metadata`): arriva insieme all'utente, senza letture in più. */
export const LANGUAGE_KEY = "language";

export function cleanLanguage(value: unknown): Language | null {
  return value === "it" || value === "en" ? value : null;
}

export function translator(language: Language): Translate {
  return (it, en) => (language === "en" ? en : it);
}

/** La lingua preferita dal telefono o dal browser: italiano se è italiano o non lo dice, altrimenti inglese. */
export function deviceLanguage(header: string | null | undefined): Language {
  const wanted = (header ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...options] = part.trim().toLowerCase().split(";");
      const quality = options.map((option) => option.trim()).find((option) => option.startsWith("q="));
      return { tag: tag.trim(), quality: quality ? Number(quality.slice(2)) || 0 : 1 };
    })
    .filter((item) => item.tag && item.quality > 0)
    .sort((left, right) => right.quality - left.quality)[0];
  if (!wanted || wanted.tag === "*") return "it";
  return wanted.tag === "it" || wanted.tag.startsWith("it-") ? "it" : "en";
}

/**
 * Chi ha un account segue la scelta salvata lì; gli account di prima delle due lingue restano in italiano,
 * a meno che non scelgano. Chi non è entrato segue la propria scelta, altrimenti la lingua del telefono.
 */
export function chooseLanguage(input: { signedIn: boolean; account?: unknown; cookie?: unknown; header?: string | null }): Language {
  if (input.signedIn) return cleanLanguage(input.account) ?? cleanLanguage(input.cookie) ?? "it";
  return cleanLanguage(input.cookie) ?? deviceLanguage(input.header);
}
