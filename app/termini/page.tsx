import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LegalLinks } from "@/components/LegalLinks";
import { getLanguage, getT } from "@/lib/server/language";
import { SHOW_TERMS } from "@/lib/legal";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Termini", "Terms"),
    description: t("Termini e condizioni di Kickoff Community.", "Kickoff Community terms and conditions."),
  };
}

export default async function TermsPage() {
  if (!SHOW_TERMS) notFound();
  const [language, t] = await Promise.all([getLanguage(), getT()]);
  return (
    <article className="stack legal-page">
      <header>
        <h1 className="section-title">{t("Termini e condizioni", "Terms and conditions")}</h1>
        <p className="lede">{t("Kickoff Community raccoglie giochi tra amici sul calcio. Creando l'account accetti queste regole.", "Kickoff Community is a collection of football games to play with friends. By creating an account you accept these terms.")}</p>
        {language === "en" ? <p className="muted">{t("", "This is a translation. If in doubt, the Italian version applies.")}</p> : null}
      </header>
      <section className="card stack">
        <h2>{t("Che cos'è", "What it is")}</h2>
        <p>{t("È uno spazio per giocare tra amici. Ogni gioco ha il suo", "It is a place to play with friends. Each game has its own")} <Link href="/survivor/regolamento">{t("regolamento", "rules")}</Link>{t(", che spiega come si entra, come si va avanti e chi vince.", ", which explain how to join, how to progress and who wins.")}</p>
        <h2>{t("Account", "Account")}</h2>
        <p>{t("Serve un'email valida e tua. Tieni per te la password. Puoi eliminare l'account quando vuoi dalla pagina Account.", "You need a valid email address of your own. Keep your password to yourself. You can delete your account whenever you like on the Account page.")}</p>
        <h2>{t("Email e telefono", "Email and phone")}</h2>
        <p>{t("Salviamo la tua email e, se lo scrivi, il tuo numero di telefono. Li usiamo per farti giocare, per gli avvisi sul gioco e", "We save your email and, if you enter it, your phone number. We use them to let you play, for notices about the game and")} <strong>{t("per proporti nuovi giochi", "to tell you about new games")}</strong> {t("di Kickoff Community. Se non vuoi più ricevere proposte basta dirlo all'organizzatore: continui a giocare lo stesso. Non li diamo a nessun altro. I dettagli sono nell'", "from Kickoff Community. If you no longer want to hear about them, just tell the organiser: you can keep playing all the same. We don't give them to anyone else. The details are in the ")}<Link href="/privacy">{t("informativa privacy", "privacy notice")}</Link>.</p>
        <h2>{t("Quota e montepremi", "Entry fee and prize pool")}</h2>
        <p>{t("Survivor può prevedere una quota e un montepremi, decisi dall'organizzatore. Si paga fuori dall'app, con PayPal («Amici e familiari») o con bonifico: l'app non incassa e non conserva soldi. Il gioco bonus è riservato a chi partecipa al torneo e non costa niente in più.", "Survivor may have an entry fee and a prize pool, set by the organiser. You pay outside the app, with PayPal (“Friends and family”) or by bank transfer: the app doesn't collect or hold any money. The bonus game is only for people taking part in the tournament and costs nothing extra.")}</p>
        <p>{t("Premi «Ho pagato» solo dopo aver pagato davvero: l'organizzatore controlla e toglie i percorsi non pagati.", "Tap “I've paid” only once you have actually paid: the organiser checks and removes entries that haven't been paid for.")}</p>
        <h2>{t("Uso corretto", "Fair use")}</h2>
        <p>{t("Un account a persona. Scegli uno username rispettoso: lo vedono gli altri. Chi imbroglia o disturba può essere escluso.", "One account per person. Choose a respectful username: other people see it. Anyone who cheats or causes trouble can be removed.")}</p>
        <h2>{t("Risultati e disponibilità", "Results and availability")}</h2>
        <p>{t("Calendario e risultati arrivano da fonti pubbliche: se c'è un errore, l'organizzatore lo corregge. L'app può fermarsi per manutenzione o per un guasto.", "Fixtures and results come from public sources: if there is a mistake, the organiser corrects it. The app may stop for maintenance or because of a fault.")}</p>
        <h2>{t("Legge applicabile", "Governing law")}</h2>
        <p>{t("Si applica la legge italiana. Per i consumatori resta il foro previsto dal codice del consumo.", "Italian law applies. For consumers, the competent court remains the one set by the Italian Consumer Code.")}</p>
        <LegalLinks />
      </section>
    </article>
  );
}
