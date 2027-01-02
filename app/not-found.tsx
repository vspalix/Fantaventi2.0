import Link from "next/link";
import { getT } from "@/lib/server/language";

export default async function NotFound() {
  const t = await getT();
  return (
    <section className="card stack">
      <h1 className="section-title">{t("Pagina non trovata", "Page not found")}</h1>
      <p>{t("L'indirizzo non esiste oppure la pagina è stata spostata.", "This address doesn't exist, or the page has moved.")}</p>
      <Link className="primary" href="/">{t("Torna all'inizio", "Back to start")}</Link>
    </section>
  );
}
