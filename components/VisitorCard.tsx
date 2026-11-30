import Link from "next/link";

/** Quello che vede chi apre una pagina del gioco senza essere entrato. */
export function VisitorCard({
  title,
  text,
  next = null,
  heading: Heading = "h2",
}: {
  title: string;
  text: string;
  /** Dove tornare dopo l'accesso, per esempio un invito in sospeso. */
  next?: string | null;
  /** «h1» nelle pagine che non hanno un altro titolo. */
  heading?: "h1" | "h2";
}) {
  const back = next ? `next=${encodeURIComponent(next)}` : "";
  return (
    <section className="card visitor-card">
      <Heading>{title}</Heading>
      <p>{text}</p>
      <div className="landing-actions">
        <Link className="primary" href={back ? `/accesso?nuovo=1&${back}` : "/accesso?nuovo=1"}>Crea il tuo account</Link>
        <Link className="ghost" href={back ? `/accesso?${back}` : "/accesso"}>Ho già un account</Link>
      </div>
      <Link className="text-button" href="/">Come si gioca</Link>
    </section>
  );
}
