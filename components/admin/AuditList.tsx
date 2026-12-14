"use client";

import { useState } from "react";
import { useShown } from "@/components/ShowMore";
import { auditArea, AUDIT_AREAS, auditText, type AuditArea } from "@/lib/admin-audit-labels";
import type { AuditRow } from "@/lib/server/audit";

const DAY = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Rome" });
const TIME = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

export function AuditList({ rows }: { rows: AuditRow[] }) {
  const [area, setArea] = useState<AuditArea | "all">("all");
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLocaleLowerCase("it-IT");
  const found = rows.filter((row) => (area === "all" || auditArea(row.action) === area)
    && (!wanted || [auditText(row.action, row.detail), row.targetName, row.adminName].join(" ").toLocaleLowerCase("it-IT").includes(wanted)));
  const list = useShown(found, 30);
  const days: { day: string; rows: AuditRow[] }[] = [];
  for (const row of list.shown) {
    const day = DAY.format(new Date(row.createdAt));
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  const present = AUDIT_AREAS.filter((item) => rows.some((row) => auditArea(row.action) === item.id));

  return (
    <div className="db gd adm">
      {rows.length > 8 ? (
        <input type="search" aria-label="Cerca nel registro" placeholder="Nome, lega o azione" value={search} onChange={(event) => setSearch(event.target.value)} />
      ) : null}
      {present.length > 1 ? (
        <div className="adm-chips" role="group" aria-label="Che cosa">
          <button type="button" aria-pressed={area === "all"} onClick={() => setArea("all")}>Tutto</button>
          {present.map((item) => <button key={item.id} type="button" aria-pressed={area === item.id} onClick={() => setArea(item.id)}>{item.label}</button>)}
        </div>
      ) : null}
      {found.length === 0 ? <p className="sa-muted gd-empty">{wanted ? "Nessuna azione trovata." : "Nessuna azione registrata."}</p> : days.map((group) => (
        <section className="sa-card db-panel" key={group.day} aria-label={group.day}>
          <header><h2 className="sa-cap">{group.day}</h2></header>
          <ul className="gd-list">
            {group.rows.map((row) => (
              <li className="gd-row" key={row.id}>
                <span className="adm-time">{TIME.format(new Date(row.createdAt))}</span>
                <span className="gd-teams">
                  <strong>{auditText(row.action, row.detail)}</strong>
                  <small>{[row.targetName, row.adminName ? `da ${row.adminName}` : null].filter(Boolean).join(" · ")}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {list.more}
    </div>
  );
}
