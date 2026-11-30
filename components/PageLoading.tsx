"use client";

import { usePathname } from "next/navigation";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { useHomeCache } from "@/components/home/HomeCache";

/**
 * Quello che si vede mentre la pagina arriva. Tornando in Dashboard compare subito quella
 * già vista; quella aggiornata la sostituisce appena arriva. Altrove, i segnaposto.
 */
export function PageLoading() {
  const pathname = usePathname();
  const { returning } = useHomeCache();
  const board = pathname === "/" ? returning() : null;
  if (board) return <HomeDashboard board={board} />;
  return (
    <div className="stack page-loading" aria-busy="true" aria-live="polite">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-card" />
      <div className="skeleton skeleton-card" />
    </div>
  );
}
