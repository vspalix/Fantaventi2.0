"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { adminSend, STATUS_LABEL } from "@/components/survivor/adminApi";
import { pushToast } from "@/lib/toast";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

type Row = { id: string; name: string; status: keyof typeof STATUS_LABEL; isTest: boolean; startMatchday: number | null; archived: boolean };

export function SurvivorTournaments({ competition, tournaments, matchdays }: { competition: Competition; tournaments: Row[]; matchdays: number[] }) {
  const game = COMPETITIONS[competition];
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [start, setStart] = useState(matchdays[0] ?? 0);

  async function create(action: "create" | "createTest") {
    setBusy(action);
    try {
      const data = await adminSend(action === "create" ? { action, name, competition, startMatchday: start || null } : { action, competition });
      router.push(`${game.adminPath}/${data.id}`);
    } catch (error) {
      pushToast("err", (error as Error).message);
      setBusy(null);
    }
  }

  const live = tournaments.filter((item) => !item.archived);
  const archived = tournaments.filter((item) => item.archived);
  const list = (rows: Row[]) => (
    <ul className="sv-list">
      {rows.map((item) => (
        <li key={item.id}>
          <Link href={`${game.adminPath}/${item.id}`}>
            <strong>{item.name}</strong>
            <small>{item.isTest ? "Prova" : item.startMatchday ? `Dalla giornata ${item.startMatchday}` : "Partenza da scegliere"}</small>
            <i data-status={item.status}>{STATUS_LABEL[item.status]}</i>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {live.length > 0 ? list(live) : null}
      {archived.length > 0 ? (
        <details className="card sa-fold">
          <summary>Archivio ({archived.length})</summary>
          <div className="stack">
            <p>I giocatori non li vedono più. Li trovi solo qui.</p>
            {list(archived)}
          </div>
        </details>
      ) : null}

      <details className="card sa-fold" open={live.length === 0}>
        <summary>Nuovo torneo vero</summary>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void create("create"); }}>
        <label>
          Nome
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder={`${game.name} 2026`} required />
        </label>
        <label>
          Parte dalla giornata di {game.league}
          <select value={start} onChange={(event) => setStart(Number(event.target.value))}>
            {matchdays.map((number) => <option key={number} value={number}>Giornata {number}</option>)}
          </select>
        </label>
        <button type="submit" className="ghost" disabled={busy !== null || !name.trim()}>
          <BusyLabel pending={busy === "create"} idle="Crea in bozza" busy="Creo…" />
        </button>
      </form>
      </details>
      <details className="card sa-fold" open={live.length === 0}>
        <summary>Prova il gioco</summary>
        <div className="stack">
          <p>Un tocco crea un torneo finto con 6 giocatori inventati. Partite e risultati li decidi tu, senza aspettare il campionato.</p>
          <button type="button" className="primary sv-big" disabled={busy !== null} onClick={() => void create("createTest")}>
            <BusyLabel pending={busy === "createTest"} idle="Crea torneo di prova" busy="Preparo…" />
          </button>
        </div>
      </details>
    </>
  );
}
