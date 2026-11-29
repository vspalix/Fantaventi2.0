"use client";

import { useState, type ReactNode } from "react";
import { ChaosDesk } from "@/components/admin/ChaosDesk";
import { MaintenanceSwitch } from "@/components/admin/MaintenanceSwitch";
import { SandboxDesk } from "@/components/admin/SandboxDesk";
import { TestLab } from "@/components/admin/TestLab";
import type { TestLabSnapshot } from "@/lib/admin-types";

/** Un gruppo di strumenti chiuso di partenza: si carica solo quando lo si apre. */
function Tool({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="adm-tool" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
      <summary>
        <span className="gd-teams"><strong>{title}</strong><small>{hint}</small></span>
        <span className="sa-chevron" aria-hidden="true">›</span>
      </summary>
      {opened ? <div className="adm-legacy">{children}</div> : null}
    </details>
  );
}

/** Manutenzione in cima, poi gli strumenti di prova: restano chiusi finché non servono. */
export function LabDesk({ lab }: { lab: TestLabSnapshot }) {
  return (
    <div className="db gd adm">
      <MaintenanceSwitch />
      <p className="gd-message adm-warning">Gli strumenti qui sotto scrivono nel database vero.</p>
      <Tool title="Squadre e giornate di prova" hint="Formazioni, voti di test, calendario, motore">
        <TestLab initial={lab} />
      </Tool>
      <Tool title="Test caos e scenari" hint="Percorsi completi in una zona isolata">
        <ChaosDesk />
      </Tool>
      <Tool title="Prova di carico" hint="Lega isolata con cento squadre">
        <SandboxDesk />
      </Tool>
    </div>
  );
}
