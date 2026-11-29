import type { ReactNode } from "react";
import { Jost } from "next/font/google";
import { AdminShell } from "@/components/admin/AdminShell";
import { checkAdminPage } from "@/components/admin/AdminGate";

const jost = Jost({ subsets: ["latin"], weight: ["400", "500", "600"], display: "swap", variable: "--font-jost" });

// Primo controllo all'apertura. Ogni pagina ripete il suo, perché nei
// passaggi tra schermate questo layout non viene rieseguito.
// Intestazione e barra in basso compaiono solo a chi ha superato il controllo.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;

  return (
    <div className={jost.variable}>
      <AdminShell>{children}</AdminShell>
    </div>
  );
}
