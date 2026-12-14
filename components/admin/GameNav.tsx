import Link from "next/link";
import type { ReactNode } from "react";
import { GameBar } from "@/components/admin/GameBar";
import { ADMIN_GAME_PAGES, ADMIN_LINKS } from "@/lib/admin-area";

const FANTA_TABS = [
  { id: "riepilogo", label: "Riepilogo", href: ADMIN_GAME_PAGES.fantaventi },
  { id: "giornata", label: ADMIN_LINKS.matchday.label, href: ADMIN_LINKS.matchday.href },
  { id: "leghe", label: ADMIN_LINKS.leagues.label, href: ADMIN_LINKS.leagues.href },
  { id: "impostazioni", label: "Impostazioni", href: `${ADMIN_GAME_PAGES.fantaventi}/impostazioni` },
] as const;

/** Le schede di FantaVenti: ognuna è una pagina a sé. Stesso ordine degli altri giochi: gioco, nome, schede. */
export function FantaNav({ current, children }: { current: (typeof FANTA_TABS)[number]["id"]; children?: ReactNode }) {
  return (
    <div className="stack">
      <GameBar current="fantaventi" />
      {children ?? <p className="sa-title">FantaVenti</p>}
      <nav className="gd-tabs" aria-label="Sezioni di FantaVenti">
        {FANTA_TABS.map((tab) => (
          <Link key={tab.id} href={tab.href} aria-current={tab.id === current ? "page" : undefined}>{tab.label}</Link>
        ))}
      </nav>
    </div>
  );
}

/** Righe che portano ad altre pagine. */
export function LinkRows({ rows }: { rows: { href: string; label: string; hint: string }[] }) {
  return (
    <div className="sa-menu">
      <section className="sa-menu-group">
        <ul>
          {rows.map((row) => (
            <li key={row.href}>
              <Link href={row.href}>
                <span className="sa-grow">
                  <strong>{row.label}</strong>
                  <small>{row.hint}</small>
                </span>
                <span className="sa-chevron" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
