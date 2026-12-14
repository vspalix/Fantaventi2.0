import type { Metadata } from "next";
import Link from "next/link";
import { RegulationReader } from "@/components/rules/RegulationReader";
import { FANTAVENTI_FAQ } from "@/lib/faq";

export const metadata: Metadata = { title: "FAQ" };

export default function FaqPage() {
  return (
    <section className="rg-page">
      <header className="lineup-head">
        <h1 className="section-title">FAQ</h1>
        <p className="small muted">Le domande più frequenti su FantaVenti.</p>
        <p className="small legal-links"><Link href="/regolamento">Regolamento</Link></p>
      </header>
      <RegulationReader markdown={FANTAVENTI_FAQ} searchLabel="Cerca una domanda…" />
    </section>
  );
}
