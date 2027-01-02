"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LANGUAGE_COOKIE, translator, type Language, type Translate } from "@/lib/i18n/language";

type Value = {
  language: Language;
  /** La lingua toccata da quando si è aperta l'app; `null` se non si è toccato niente. */
  picked: Language | null;
  t: Translate;
  pick: (language: Language) => void;
};

const Context = createContext<Value>({ language: "it", picked: null, t: translator("it"), pick: () => {} });

export function LanguageProvider({ language: fromServer, children }: { language: Language; children: ReactNode }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Language | null>(null);
  const language = picked ?? fromServer;
  const value = useMemo<Value>(() => ({
    language,
    picked,
    t: translator(language),
    // I testi cambiano subito; le parti scritte dal server arrivano un attimo dopo.
    pick: (next) => {
      document.cookie = `${LANGUAGE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
      document.documentElement.lang = next;
      setPicked(next);
      router.refresh();
    },
  }), [language, picked, router]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLanguage() {
  return useContext(Context);
}

export function useT() {
  return useContext(Context).t;
}
