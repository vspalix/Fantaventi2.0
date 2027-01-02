import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LegalLinks } from "@/components/LegalLinks";
import { SHOW_TERMS } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Termini",
  description: "Termini e condizioni di Kickoff Community.",
};

export default function TermsPage() {
  if (!SHOW_TERMS) notFound();
  return (
    <article className="stack legal-page">
      <header>
        <h1 className="section-title">Termini e condizioni</h1>
        <p className="lede">Kickoff Community raccoglie giochi tra amici sul calcio. Creando l&apos;account accetti queste regole.</p>
      </header>
      <section className="card stack">
        <h2>Che cos&apos;è</h2>
        <p>È uno spazio per giocare tra amici. Ogni gioco ha il suo <Link href="/survivor/regolamento">regolamento</Link>, che spiega come si entra, come si va avanti e chi vince.</p>
        <h2>Account</h2>
        <p>Serve un&apos;email valida e tua. Tieni per te la password. Puoi eliminare l&apos;account quando vuoi dalla pagina Account.</p>
        <h2>Email e telefono</h2>
        <p>Salviamo la tua email e, se lo scrivi, il tuo numero di telefono. Li usiamo per farti giocare, per gli avvisi sul gioco e <strong>per proporti nuovi giochi</strong> di Kickoff Community. Se non vuoi più ricevere proposte basta dirlo all&apos;organizzatore: continui a giocare lo stesso. Non li diamo a nessun altro. I dettagli sono nell&apos;<Link href="/privacy">informativa privacy</Link>.</p>
        <h2>Quota e montepremi</h2>
        <p>Survivor può prevedere una quota e un montepremi, decisi dall&apos;organizzatore. Si paga fuori dall&apos;app, con PayPal («Amici e familiari») o con bonifico: l&apos;app non incassa e non conserva soldi. Il gioco bonus è riservato a chi partecipa al torneo e non costa niente in più.</p>
        <p>Premi «Ho pagato» solo dopo aver pagato davvero: l&apos;organizzatore controlla e toglie i percorsi non pagati.</p>
        <h2>Uso corretto</h2>
        <p>Un account a persona. Scegli uno username rispettoso: lo vedono gli altri. Chi imbroglia o disturba può essere escluso.</p>
        <h2>Risultati e disponibilità</h2>
        <p>Calendario e risultati arrivano da fonti pubbliche: se c&apos;è un errore, l&apos;organizzatore lo corregge. L&apos;app può fermarsi per manutenzione o per un guasto.</p>
        <h2>Legge applicabile</h2>
        <p>Si applica la legge italiana. Per i consumatori resta il foro previsto dal codice del consumo.</p>
        <LegalLinks />
      </section>
    </article>
  );
}
