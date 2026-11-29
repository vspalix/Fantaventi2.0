"use client";

import { useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { request, useSave } from "@/components/admin/save";

export type ImportOptions = {
  competitions: { id: string; code: string }[];
  seasons: { id: string; code: string; competitionId: string }[];
  listoneProviders: { id: string; label: string }[];
  activeSeasonId: string | null;
};

type Result = {
  seasonCode: string;
  currentGameweek: number;
  active: number;
  created: number;
  updated: number;
  moved: number;
  released: number;
  clubsCreated: number;
};

export function seasonName(options: ImportOptions, seasonId: string) {
  const season = options.seasons.find((item) => item.id === seasonId);
  const competition = options.competitions.find((item) => item.id === season?.competitionId);
  // «serie_a» si legge «Serie A».
  const name = (competition?.code ?? "").split(/[_-]/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return season ? `${name} ${season.code}`.trim() : "";
}

export function ListImport({ options, initialSeasonId, onImported }: { options: ImportOptions; initialSeasonId: string; onImported: () => Promise<void> }) {
  const [seasonId, setSeasonId] = useState(initialSeasonId);
  const [provider, setProvider] = useState(options.listoneProviders[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [round, setRound] = useState(0);
  const { pending, run } = useSave();
  const season = options.seasons.find((item) => item.id === seasonId);

  function start() {
    if (!file || !season) return;
    if (!window.confirm(`Importare «${file.name}» in ${seasonName(options, season.id)}? Aggiorna calciatori, ruoli, squadre e cessioni per tutte le leghe.`)) return;
    setResult(null);
    void run(async () => {
      const data = new FormData();
      data.set("provider", provider);
      data.set("competitionId", season.competitionId);
      data.set("seasonId", season.id);
      data.set("file", file);
      const body = await request<Result>("/api/admin/import-quotations", { method: "POST", body: data });
      setResult(body);
      setFile(null);
      setRound((value) => value + 1);
      await onImported();
      return `Listone importato: ${body.active} attivi.`;
    });
  }

  if (options.seasons.length === 0) return <p className="gd-message" data-tone="bad">Crea prima una lega della stagione da aggiornare.</p>;
  return (
    <section className="sa-card db-panel" aria-label="Importa il listone">
      {options.listoneProviders.length > 1 ? (
        <label className="adm-field">
          <span>Fonte del file</span>
          <select value={provider} onChange={(event) => setProvider(event.target.value)}>
            {options.listoneProviders.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      ) : null}
      {options.seasons.length > 1 ? (
        <label className="adm-field">
          <span>Stagione</span>
          <select value={seasonId} onChange={(event) => setSeasonId(event.target.value)}>
            {options.seasons.map((item) => <option key={item.id} value={item.id}>{seasonName(options, item.id)}</option>)}
          </select>
        </label>
      ) : <p className="sa-muted">Stagione {seasonName(options, seasonId)}{options.listoneProviders.length === 1 ? ` · file ${options.listoneProviders[0].label}` : ""}</p>}
      <label className="adm-field">
        <span>File delle quotazioni (.xlsx)</span>
        <input key={round} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={pending} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
      </label>
      <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !file || !season} aria-busy={pending} onClick={start}>
        <BusyLabel pending={pending} idle="Importa il listone" busy="Importo…" />
      </button>
      {result ? (
        <>
          <p className="gd-message" data-tone="ok" role="status">Fatto: stagione {result.seasonCode}, giornata {result.currentGameweek}, {result.active} attivi.</p>
          <ul className="db-tiles">
            <li><b>{result.created}</b><small>Nuovi</small></li>
            <li><b>{result.moved}</b><small>Trasferiti</small></li>
            <li><b>{result.released}</b><small>Ceduti</small></li>
          </ul>
          <p className="db-note">Aggiornati: {result.updated}. Squadre create: {result.clubsCreated}.</p>
        </>
      ) : null}
      <p className="db-note">I ceduti chiudono solo la registrazione in corso: lo storico resta. I ruoli corretti a mano restano.</p>
    </section>
  );
}
