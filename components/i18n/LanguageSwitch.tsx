"use client";

import { useLanguage } from "@/components/i18n/LanguageProvider";
import type { Language } from "@/lib/i18n/language";

/** Ogni lingua è scritta nella sua lingua: la riconosce anche chi non capisce il resto della pagina. */
const NAMES: [Language, string][] = [["it", "Italiano"], ["en", "English"]];

export function LanguageSwitch({ onPick, disabled = false }: { onPick?: (language: Language) => void; disabled?: boolean }) {
  const { language, pick } = useLanguage();
  return (
    <div className="lang-switch" role="group" aria-label="Lingua / Language">
      {NAMES.map(([id, name]) => (
        <button
          key={id}
          type="button"
          lang={id}
          aria-pressed={language === id}
          disabled={disabled}
          onClick={() => {
            if (id !== language) (onPick ?? pick)(id);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
