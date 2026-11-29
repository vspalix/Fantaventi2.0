import Link from "next/link";

export default function NotFound() {
  return (
    <section className="card stack">
      <h1 className="section-title">Pagina non trovata</h1>
      <p>L&apos;indirizzo non esiste oppure la pagina è stata spostata.</p>
      <Link className="primary" href="/">Torna all&apos;inizio</Link>
    </section>
  );
}
