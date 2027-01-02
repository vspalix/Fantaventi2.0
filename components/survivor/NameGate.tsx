"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { BusyLabel } from "@/components/BusyLabel";
import { requestErrorText } from "@/lib/request-error";

/** Chi non ha mai scritto nome e cognome li scrive qui, una volta sola, prima di aprire il gioco. */
export function NameGate({ initial }: { initial: { firstName: string; lastName: string } }) {
  const { language, t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [opening, startOpening] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = saving || opening;

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/account/name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || t("Salvataggio non riuscito. Riprova.", "We couldn't save it. Please try again."));
      startOpening(() => router.refresh());
    } catch (reason) {
      setError(requestErrorText(reason, language));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card stack" onSubmit={(event) => void save(event)}>
      <h1>{t("Come ti chiami?", "What's your name?")}</h1>
      <p>{t("Scrivi nome e cognome per continuare. Li vede solo l'organizzatore: gli altri vedono il tuo username.", "Enter your first and last name to continue. Only the organiser sees them: everyone else sees your username.")}</p>
      <label>
        {t("Nome", "First name")}
        <input value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} autoComplete="given-name" minLength={2} maxLength={40} required />
      </label>
      <label>
        {t("Cognome", "Last name")}
        <input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} autoComplete="family-name" minLength={2} maxLength={40} required />
      </label>
      {error ? <p className="banner" role="alert">{error}</p> : null}
      <button className="primary" type="submit" disabled={busy}><BusyLabel pending={busy} idle={t("Salva e continua", "Save and continue")} busy={t("Salvo…", "Saving…")} /></button>
    </form>
  );
}
