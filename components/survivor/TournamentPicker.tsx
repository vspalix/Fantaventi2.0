"use client";

import { useRouter } from "next/navigation";
import { STATUS_LABEL } from "@/components/survivor/adminApi";

type Row = { id: string; name: string; status: keyof typeof STATUS_LABEL; isTest: boolean; archived: boolean };

/** Quale torneo si sta guardando, quando ce n'è più di uno. */
export function TournamentPicker({ path, current, tournaments }: { path: string; current: string; tournaments: Row[] }) {
  const router = useRouter();
  const live = tournaments.filter((item) => !item.archived);
  const archived = tournaments.filter((item) => item.archived);
  return (
    <label className="adm-field">
      <span>Torneo</span>
      <select value={current} onChange={(event) => router.push(`${path}/${event.target.value}`)}>
        {/* I tornei veri per primi, quelli di prova e l'archivio in gruppi a parte. */}
        {live.filter((item) => !item.isTest).map((item) => (
          <option key={item.id} value={item.id}>{item.name} · {STATUS_LABEL[item.status]}</option>
        ))}
        {live.some((item) => item.isTest) ? (
          <optgroup label="Prove">
            {live.filter((item) => item.isTest).map((item) => (
              <option key={item.id} value={item.id}>{item.name} · {STATUS_LABEL[item.status]}</option>
            ))}
          </optgroup>
        ) : null}
        {archived.length > 0 ? (
          <optgroup label="Archivio">
            {archived.map((item) => <option key={item.id} value={item.id}>{item.name} · {STATUS_LABEL[item.status]}</option>)}
          </optgroup>
        ) : null}
      </select>
    </label>
  );
}
