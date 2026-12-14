"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { jobWhen, JOB_NAMES } from "@/components/admin/JobLog";
import { LinkRows } from "@/components/admin/GameNav";
import type { OpsDiagnostics } from "@/lib/server/ops-diagnostics";

const STATUS = { success: "Ok", skipped: "Saltato", error: "Errore", missing: "Mai eseguito" } as const;
const TONE = { success: "ok", skipped: "muted", error: "bad", missing: "muted" } as const;

/** Sola lettura: cosa non va, i giri automatici e la giornata in corso. */
export function DiagnosticsDesk({ data }: { data: OpsDiagnostics }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const fine = data.anomalies.length === 0;

  return (
    <div className="db gd adm">
      <section className="sa-card db-panel gd-next" data-tone={fine ? "ok" : "bad"} aria-label="Anomalie">
        <div>
          <strong>{fine ? "Tutto in ordine" : data.anomalies.length === 1 ? "1 cosa da guardare" : `${data.anomalies.length} cose da guardare`}</strong>
          {fine ? <p>Nessuna anomalia sui dati letti adesso.</p> : data.anomalies.map((item) => <p key={item}>{item}</p>)}
        </div>
        <button className="sa-btn sa-btn-dark" type="button" onClick={() => router.refresh()}>Ricontrolla</button>
      </section>

      <section className="sa-card db-panel" aria-label="Giri automatici">
        <header><h2 className="sa-cap">Giri automatici</h2></header>
        <ul className="gd-list">
          {data.jobs.map((job) => (
            <li key={job.jobType}>
              <button type="button" className="adl-row" aria-expanded={open === job.jobType} onClick={() => setOpen(open === job.jobType ? null : job.jobType)}>
                <span className="gd-teams">
                  <strong>{job.label || JOB_NAMES[job.jobType]}</strong>
                  <small>{job.at ? `Ultimo giro ${jobWhen(job.at)}${job.origin === "manual" ? " · a mano" : ""}` : "Nessun giro registrato"}</small>
                </span>
                <span className="adl-pill" data-tone={TONE[job.status]}>{STATUS[job.status]}</span>
              </button>
              {open === job.jobType ? <p className="db-note adm-detail">{job.message || "Nessun dettaglio."}{job.recordsWritten ? ` · righe scritte: ${job.recordsWritten}` : ""}</p> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="sa-card db-panel" aria-label="Giornata in corso">
        <header><h2 className="sa-cap">{data.matchday.label}</h2></header>
        <dl className="db-facts">
          <div><dt>Fase</dt><dd>{data.matchday.phase}</dd></div>
          <div><dt>Chiusura formazioni</dt><dd>{jobWhen(data.matchday.deadlineAt)}</dd></div>
          <div><dt>Primo calcio d&apos;inizio</dt><dd>{jobWhen(data.matchday.firstKickoffAt)}</dd></div>
          <div><dt>Telegram</dt><dd>{data.telegramConfigured ? "configurato" : "non configurato"}</dd></div>
          <div><dt>Riepiloghi di prova</dt><dd>{data.notifyOnSyncSuccess ? "accesi" : "spenti"}</dd></div>
        </dl>
        <p className="db-note">{data.matchday.matchesLabel}</p>
      </section>

      {/* Lo storico completo sta in «Letture e sveglie»: qui solo il collegamento, per non averlo due volte. */}
      <LinkRows rows={[{ href: "/admin/laboratorio/sincronizzazioni", label: "Storico delle letture", hint: "In «Letture e sveglie», con i filtri" }]} />
    </div>
  );
}
