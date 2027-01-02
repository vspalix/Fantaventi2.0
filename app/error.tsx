"use client";

import { useT } from "@/components/i18n/LanguageProvider";

// Compare quando una schermata non riesce a caricarsi. I dettagli li riceve l'amministratore.
export default function ErrorPage() {
  const t = useT();
  return (
    <section className="card stack" role="alert">
      <h2>{t("Qualcosa non ha funzionato", "Something went wrong")}</h2>
      <p>{t("La schermata non si è caricata. Riprova tra poco.", "This screen didn't load. Please try again shortly.")}</p>
      <button className="primary" type="button" onClick={() => window.location.reload()}>{t("Riprova", "Try again")}</button>
      <a href="/">{t("Torna alla home", "Back to home")}</a>
    </section>
  );
}
