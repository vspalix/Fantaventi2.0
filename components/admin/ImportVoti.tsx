"use client";

import { useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { LoadedVotes } from "@/components/admin/LoadedVotes";
import { request, useSave } from "@/components/admin/save";
import { BusyLabel } from "@/components/BusyLabel";
import { pickCurrentWeek, weekStatusLabel } from "@/lib/admin-matchday";

export type VoteOptions = {
  gameweeks: { id: string; number: number; status: string; seasonId: string }[];
  voteProviders: { id: string; label: string }[];
  activeSeasonId: string | null;
};

type Result = {
  gameweekNumber: number;
  rated: number;
  skippedWithoutVote?: number;
  unknown?: number;
  provisionalTeams?: number;
  officialRecalculated?: boolean;
  officialSkipped?: boolean;
};

/** I file `.json` e `.csv` sono quelli di emergenza: chiudono le partite e fanno partire il calcolo. */
const isEmergency = (name: string) => /\.(json|csv)$/i.test(name);

export function ImportVoti({ options }: { options: VoteOptions }) {
  // La stagione in corso, se è tra quelle dell'admin; altrimenti la prima.
  const season = options.gameweeks.some((week) => week.seasonId === options.activeSeasonId)
    ? options.activeSeasonId
    : options.gameweeks[0]?.seasonId;
  const weeks = options.gameweeks.filter((week) => week.seasonId === season).sort((left, right) => left.number - right.number);
  const [weekId, setWeekId] = useState(() => pickCurrentWeek(weeks)?.id ?? "");
  const [provider, setProvider] = useState(options.voteProviders[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [replace, setReplace] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [stamp, setStamp] = useState(0);
  const { pending, run } = useSave();
  const index = weeks.findIndex((week) => week.id === weekId);
  const week = weeks[index] ?? null;

  if (!week) return <p className="gd-message" data-tone="bad">Crea prima una lega della stagione: i voti si caricano da lì.</p>;
  const final = week.status === "final";
  const emergency = file ? isEmergency(file.name) : false;

  function choose(id: string) {
    setWeekId(id);
    setResult(null);
  }

  function start() {
    if (!file || !week) return;
    const effect = emergency
      ? "È un file di emergenza: le partite della giornata risultano chiuse e parte il calcolo."
      : week.status === "scored" ? "La giornata è già calcolata: i punteggi vengono ricalcolati." : "I punteggi provvisori vengono aggiornati.";
    if (!window.confirm(`Caricare «${file.name}» nella giornata ${week.number}? ${effect}`)) return;
    setResult(null);
    void run(async () => {
      const data = new FormData();
      data.set("gameweekId", week.id);
      data.set("provider", emergency ? "emergency-votes" : provider);
      if (replace && !emergency) data.set("replace", "1");
      data.set("file", file);
      const body = await request<Result>("/api/admin/import-votes", { method: "POST", body: data });
      setResult(body);
      setFile(null);
      setStamp((value) => value + 1);
      return `Giornata ${body.gameweekNumber}: ${body.rated} voti scritti.`;
    });
  }

  const recalculated = result ? result.officialRecalculated || result.officialSkipped === false : false;

  return (
    <div className="db gd adm">
      <div className="gd-week">
        <button type="button" aria-label="Giornata precedente" disabled={index <= 0} onClick={() => choose(weeks[index - 1].id)}>‹</button>
        <span className="adl-week"><strong>Giornata {week.number}</strong><small>{weekStatusLabel(week.status, false)}</small></span>
        <button type="button" aria-label="Giornata successiva" disabled={index >= weeks.length - 1} onClick={() => choose(weeks[index + 1].id)}>›</button>
      </div>

      <section className="sa-card db-panel" aria-label="Carica un file di voti">
        <header><h2 className="sa-cap">Carica un file</h2></header>
        {final ? <p className="sa-muted">La giornata è chiusa: i voti non si cambiano più. Un punteggio si corregge da «Leghe».</p> : (
          <>
            <label className="adm-field">
              <span>Excel dei voti, oppure CSV o JSON di emergenza</span>
              <input
                key={stamp}
                type="file"
                accept=".xlsx,.json,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/json,text/csv"
                disabled={pending}
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
            {!emergency && options.voteProviders.length > 1 ? (
              <label className="adm-field">
                <span>Fonte del file</span>
                <select value={provider} onChange={(event) => setProvider(event.target.value)}>
                  {options.voteProviders.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
            ) : null}
            {!emergency ? (
              <label className="adm-row">
                <span className="gd-teams"><strong>Sostituisci i voti già caricati</strong><small>Serve per ricaricare lo stesso file</small></span>
                <Switch label="Sostituisci i voti già caricati" checked={replace} onChange={setReplace} />
              </label>
            ) : <p className="gd-message adm-warning">File di emergenza: chiude le partite della giornata e calcola. Una riga sbagliata lo blocca tutto.</p>}
            <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !file} aria-busy={pending} onClick={start}>
              <BusyLabel pending={pending} idle="Carica i voti" busy="Carico…" />
            </button>
          </>
        )}
        {result ? (
          <p className="gd-message" data-tone="ok" role="status">
            Giornata {result.gameweekNumber}: {result.rated} voti scritti
            {result.skippedWithoutVote ? `, ${result.skippedWithoutVote} senza voto lasciati com'erano` : ""}
            {result.unknown ? `, ${result.unknown} codici sconosciuti` : ""}.
            {recalculated ? " Punteggi ricalcolati." : ""}
          </p>
        ) : null}
      </section>

      <section className="sa-card db-panel" aria-label="Voti caricati">
        <header><h2 className="sa-cap">Voti caricati</h2></header>
        <LoadedVotes gameweekId={week.id} reloadToken={stamp} embedded />
      </section>
    </div>
  );
}
