import type { Metadata } from "next";
import { LegalLinks } from "@/components/LegalLinks";
import { getLanguage, getT } from "@/lib/server/language";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Privacy", "Privacy"),
    description: t("Informativa sul trattamento dei dati personali di Kickoff Community.", "How Kickoff Community handles personal data."),
  };
}

export default async function PrivacyPage() {
  const [language, t] = await Promise.all([getLanguage(), getT()]);
  return (
    <article className="stack legal-page">
      <header>
        <h1 className="section-title">{t("Informativa privacy", "Privacy notice")}</h1>
        <p className="lede">{t("Come Kickoff Community tratta i dati di chi crea un account. FantaVenti è gratuito. Survivor e Last Man Standing possono prevedere una quota, che si paga fuori dall'app: l'app non incassa denaro e non raccoglie dati di pagamento.", "How Kickoff Community handles the data of people who create an account. FantaVenti is free. Survivor and Last Man Standing may have an entry fee, which is paid outside the app: the app doesn't collect money or payment details.")}</p>
        {language === "en" ? <p className="muted">{t("", "This is a translation. If in doubt, the Italian version applies.")}</p> : null}
      </header>
      <section className="card stack">
        {/* RIMANDATO, deciso dal proprietario il 14/12/2026: da fare più avanti, non è un difetto da segnalare nei controlli. Manca il nome (o ragione sociale) e un contatto del titolare. */}
        <h2>{t("Titolare", "Data controller")}</h2>
        <p>{t("L'app registra anche in quali giorni la apri, per capire chi la sta usando.", "The app also records the days on which you open it, to understand who is using it.")}</p>
        <p>{t("Il titolare del trattamento è chi gestisce Kickoff Community. I diritti si esercitano dall'account, con la cancellazione, oppure scrivendo dall'email usata per la registrazione.", "The data controller is whoever runs Kickoff Community. You can exercise your rights from your account, by deleting it, or by writing from the email address you signed up with.")}</p>
        <h2>{t("Dati trattati", "Data we handle")}</h2>
        <p>{t("Alla registrazione chiediamo username, nome, cognome, email e password; il telefono è facoltativo. Poi salviamo la squadra, la rosa, le formazioni, le iscrizioni alle leghe e, se le attivi, le notifiche sul dispositivo.", "When you sign up we ask for your username, first name, last name, email and password; your phone number is optional. We then save your team, squad, line-ups, league memberships and, if you turn them on, notifications on your device.")}</p>
        <h2>{t("Perché li usiamo", "Why we use it")}</h2>
        <p>{t("I dati servono a creare l'account, farti giocare e mostrare classifica e punteggi. La base è l'esecuzione del servizio che hai chiesto registrandoti. Usiamo email e telefono anche per proporti nuovi giochi di Kickoff Community: se non vuoi, basta dirlo all'organizzatore e continui a giocare lo stesso. Non usiamo i dati per pubblicità di terzi, per scommesse o per decisioni automatizzate che producano effetti giuridici.", "We need the data to create your account, let you play and show standings and scores. The legal basis is the performance of the service you asked for by signing up. We also use your email and phone number to tell you about new Kickoff Community games: if you don't want this, just tell the organiser and you can keep playing all the same. We don't use the data for third-party advertising, for betting or for automated decisions that have legal effects.")}</p>
        <h2>{t("Chi li riceve", "Who receives it")}</h2>
        <p>{t("Il database e l'accesso sono su Supabase. Il sito è ospitato su Vercel. Non vendiamo i dati e non li cediamo a bookmaker.", "The database and sign-in run on Supabase. The site is hosted on Vercel. We don't sell your data and we don't pass it on to bookmakers.")}</p>
        <h2>{t("Per quanto tempo", "How long we keep it")}</h2>
        <p>{t("I dati restano finché l'account è attivo. Quando elimini l'account, cancelliamo il profilo, la rosa, le formazioni e l'utente di autenticazione. Se sei presidente di una lega con altri giocatori, la cancellazione resta bloccata finché non trasferisci il ruolo o sciogli la lega, così non sparisce il gruppo degli altri.", "We keep your data for as long as your account is active. When you delete your account, we delete your profile, squad, line-ups and sign-in user. If you are the president of a league with other players, deletion is blocked until you hand over the role or close the league, so the others don't lose their group.")}</p>
        <h2>{t("I tuoi diritti", "Your rights")}</h2>
        <p>{t("Puoi chiedere accesso, rettifica, cancellazione, limitazione e opposizione, e puoi proporre reclamo al Garante per la protezione dei dati personali. La cancellazione è nella pagina Account: scrivi ELIMINA e confermi. Subito dopo esci dall'app.", "You can ask for access, correction, deletion and restriction, you can object, and you can lodge a complaint with the Italian data protection authority (Garante per la protezione dei dati personali). You can delete your account on the Account page: type ELIMINA and confirm. You are then signed out straight away.")}</p>
        <LegalLinks />
      </section>
    </article>
  );
}
