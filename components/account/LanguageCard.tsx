"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { readableError, readAction } from "@/lib/feedback";
import type { Language } from "@/lib/i18n/language";

export function LanguageCard() {
  const router = useRouter();
  const { language, pick, t } = useLanguage();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(next: Language) {
    const before = language;
    setError(null);
    setPending(true);
    // Cambia subito; se il salvataggio non riesce si torna a prima.
    pick(next);
    try {
      await readAction(await fetch("/api/account/language", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: next }),
      }));
      // Ora anche le parti scritte dal server conoscono la scelta.
      router.refresh();
    } catch (reason) {
      pick(before);
      setError(readableError(reason, t("Lingua non salvata. Riprova.", "Language not saved. Please try again."), before));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card stack">
      <h2>{t("Lingua", "Language")}</h2>
      <LanguageSwitch onPick={(next) => void save(next)} disabled={pending} />
      {error ? <p className="banner" role="alert">{error}</p> : null}
    </section>
  );
}
