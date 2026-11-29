"use client";

import { useState } from "react";
import { useShown } from "@/components/ShowMore";
import type { SyncLogRow } from "@/lib/server/system-settings";

export const JOB_NAMES = { votes: "Voti", availability: "Indisponibili", kickoffs: "Orari", reminders: "Promemoria" } as const;
const ORIGIN = { cron: "automatico", manual: "a mano" } as const;
const RESULT = { success: "Ok", skipped: "Saltato", error: "Errore" } as const;
const TONE = { success: "ok", skipped: "muted", error: "bad" } as const;

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

export function jobWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : WHEN.format(date);
}

type Job = SyncLogRow["jobType"];

/** Lo storico dei giri, con i filtri: usato in «Diagnostica» e in «Letture e sveglie». */
export function JobLog({ rows }: { rows: SyncLogRow[] }) {
  const [job, setJob] = useState<Job | "all">("all");
  const [errors, setErrors] = useState(false);
  const found = rows.filter((row) => (job === "all" || row.jobType === job) && (!errors || row.status === "error"));
  const list = useShown(found, 8);
  const jobs = [...new Set(rows.map((row) => row.jobType))];

  return (
    <section className="sa-card db-panel" aria-label="Storico dei giri">
      <header>
        <h2 className="sa-cap">Storico</h2>
        <button className="adm-add" type="button" aria-pressed={errors} onClick={() => setErrors(!errors)}>{errors ? "Mostra tutti" : "Solo errori"}</button>
      </header>
      {jobs.length > 1 ? (
        <div className="adm-chips adm-wrap" role="group" aria-label="Tipo di giro">
          <button type="button" aria-pressed={job === "all"} onClick={() => setJob("all")}>Tutti</button>
          {jobs.map((item) => <button key={item} type="button" aria-pressed={job === item} onClick={() => setJob(item)}>{JOB_NAMES[item]}</button>)}
        </div>
      ) : null}
      {found.length === 0 ? <p className="sa-muted gd-empty">{errors ? "Nessun errore." : "Nessun giro registrato."}</p> : (
        <ul className="gd-list">
          {list.shown.map((row) => (
            <li className="gd-row" key={row.id}>
              <span className="gd-teams">
                <strong>{JOB_NAMES[row.jobType]} · {jobWhen(row.createdAt)}</strong>
                <small>{row.message || "Nessun dettaglio."}{row.recordsWritten ? ` · righe: ${row.recordsWritten}` : ""} · {ORIGIN[row.triggerSource]}</small>
              </span>
              <span className="adl-pill" data-tone={TONE[row.status]}>{RESULT[row.status]}</span>
            </li>
          ))}
        </ul>
      )}
      {list.more}
    </section>
  );
}
