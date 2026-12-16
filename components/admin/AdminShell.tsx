"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ViewSwitch } from "@/components/ViewSwitch";
import { activeAdminTab, ADMIN_TABS } from "@/lib/admin-area";

/** Un disegno per ogni voce della barra, nell'ordine di ADMIN_TABS. */
const TAB_ICONS = [
  <path key="dashboard" d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z" />,
  <g key="giochi"><circle cx="12" cy="12" r="8.500" /><path d="M12 8.200 15.600 10.800 14.200 15H9.800L8.400 10.800zM12 3.500v4.700M20.100 9.400l-4.500 1.400M17 18.900 14.200 15M7 18.900 9.800 15M3.900 9.400l4.500 1.400" /></g>,
  <g key="persone"><circle cx="9" cy="8.500" r="3.300" /><path d="M3.500 19.500c.4-3.400 2.6-5.2 5.5-5.2s5.1 1.800 5.500 5.2M15.500 5.600a3.100 3.100 0 0 1 0 5.8M17 14.600c2 .5 3.2 2.2 3.500 4.900" /></g>,
  <path key="messaggi" d="M6.500 10a5.500 5.500 0 0 1 11 0c0 5 2 6 2 6h-15s2-1 2-6M10 19.500a2.100 2.100 0 0 0 4 0" />,
  <path key="altro" d="M5 7h14M5 12h14M5 17h14" />,
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const active = activeAdminTab(pathname);

  return (
    <div className="sa-root">
      <header className="sa-top">
        <Link href="/admin" className="sa-brand">
          <img src="/brand/mark.svg" alt="" width={30} height={30} />
          <span className="sa-brand-name">Kickoff Community</span>
          <span className="sa-chip">Admin</span>
        </Link>
        <span className="sa-spacer" />
        <ViewSwitch to="player" compact className="sa-switch-top" />
      </header>

      <div className="sa-main">{children}</div>

      <nav className="sa-tabbar" aria-label="Area admin">
        {ADMIN_TABS.map((tab, index) => (
          <Link key={tab.href} href={tab.href} data-active={active === tab.href} aria-current={pathname === tab.href ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TAB_ICONS[index]}</svg>
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
