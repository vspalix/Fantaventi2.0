"use client";

import { useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { JobLog } from "@/components/admin/JobLog";
import { json, request, useSave } from "@/components/admin/save";
import { BusyLabel } from "@/components/BusyLabel";
import type { SyncLogRow, SystemSettings } from "@/lib/server/system-settings";

function describe(body: Record<string, unknown>) {
  if (typeof body.reason === "string") return body.reason;
  if (Array.isArray(body.synced)) {
    const errors = Array.isArray(body.errors) ? body.errors.length : 0;
    return errors ? `Aggiornati ${body.synced.length} incontri, con ${errors} errori.` : `Aggiornati ${body.synced.length} incontri.`;
  }
  return "Operazione conclusa.";
}

type Flag = "autoSyncEnabled" | "halftimeReadEnabled" | "notifyOnSyncSuccess";

const FLAGS: { key: Flag; title: string; hint: string; off?: string }[] = [
  { key: "autoSyncEnabled", title: "Letture automatiche", hint: "Voti e indisponibili si aggiornano da soli", off: "Spegnere le letture automatiche? Voti e indisponibili non si aggiorneranno più finché non le riaccendi." },
  { key: "halftimeReadEnabled", title: "Voti a fine primo tempo", hint: "Una lettura in più per ogni partita" },
  { key: "notifyOnSyncSuccess", title: "Riepilogo su Telegram", hint: "A ogni lettura; errori e «giornata calcolata» arrivano sempre" },
];

export function SyncDesk({ initial, initialLogs }: { initial: SystemSettings; initialLogs: SyncLogRow[] }) {
  const [settings, setSettings] = useState(initial);
  const [source, setSource] = useState({ votesProvider: initial.votesProvider === "custom" ? "custom" : "fantacalcio", votesSourceUrl: initial.votesSourceUrl });
  const [logs, setLogs] = useState(initialLogs);
  const [result, setResult] = useState<string | null>(null);
  const [running, setRunning] = useState<"votes" | "availability" | null>(null);
  const { pending, run } = useSave();
  const sourceDirty = source.votesSourceUrl !== settings.votesSourceUrl || source.votesProvider !== (settings.votesProvider === "custom" ? "custom" : "fantacalcio");

  async function save(next: SystemSettings, done: string) {
    const before = settings;
    // L'interruttore si muove subito; se il salvataggio non riesce torna indietro.
    setSettings(next);
    const ok = await run(async () => {
      const body = await request<{ settings?: SystemSettings; notice?: string | null }>("/api/admin/sync-settings", json(next));
      if (!body.settings) throw new Error("Salvataggio non riuscito.");
      setSettings(body.settings);
      return body.notice || done;
    });
    if (!ok) setSettings(before);
  }

  async function reloadLogs() {
    setLogs((await request<{ logs?: SyncLogRow[] }>("/api/admin/sync-settings")).logs ?? []);
  }

  function force(kind: "votes" | "availability") {
    const label = kind === "votes" ? "i voti" : "gli indisponibili";
    if (!window.confirm(`Leggere adesso ${label}? Parte subito e contatta la fonte, anche fuori orario.`)) return;
    setRunning(kind);
    setResult(null);
    void run(async () => {
      const body = await request<Record<string, unknown>>(kind === "votes" ? "/api/cron/sync-match-votes" : "/api/cron/sync-availability", json({ force: true }));
      const text = describe(body);
      setResult(text);
      await reloadLogs();
      return text;
    }).finally(() => setRunning(null));
  }

  function telegram(kind: "alert" | "error") {
    void run(async () => {
      const body = await request<{ ok?: boolean; outcome?: string; warning?: string | null; error?: string }>(
        "/api/admin/telegram-test",
        kind === "error" ? json({ kind: "error" }) : { method: "POST" },
      );
      if (!body.ok) throw new Error(body.error ?? "Messaggio di prova non inviato.");
      if (kind === "error") return body.outcome === "grouped" ? "Un avviso di prova è già partito nell'ultima ora." : "Avviso di errore finto inviato su Telegram.";
      return body.warning ? `Messaggio di prova inviato. ${body.warning}` : "Messaggio di prova inviato su Telegram.";
    });
  }

  return (
    <div className="db gd adm">
      {!settings.ready ? <p className="gd-message" data-tone="bad">Le letture non si possono configurare: manca una modifica al database.</p> : null}

      <section className="sa-card db-panel" aria-label="Automatico">
        <ul className="gd-list">
          {FLAGS.map((flag) => (
            <li className="adm-row" key={flag.key}>
              <span className="gd-teams"><strong>{flag.title}</strong><small>{flag.hint}</small></span>
              <Switch
                label={flag.title}
                checked={settings[flag.key]}
                disabled={!settings.ready || pending}
                onChange={(value) => {
                  if (!value && flag.off && !window.confirm(flag.off)) return;
                  void save({ ...settings, [flag.key]: value }, `${flag.title}: ${value ? "sì" : "no"}.`);
                }}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className="sa-card db-panel" aria-label="Leggi adesso">
        <header><h2 className="sa-cap">Leggi adesso</h2></header>
        <div className="gd-actions">
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending} aria-busy={running === "votes"} onClick={() => force("votes")}>
            <BusyLabel pending={running === "votes"} idle="Voti" busy="Leggo…" />
          </button>
          <button className="sa-btn sa-btn-line" type="button" disabled={pending} aria-busy={running === "availability"} onClick={() => force("availability")}>
            <BusyLabel pending={running === "availability"} idle="Indisponibili" busy="Leggo…" />
          </button>
        </div>
        {result ? <p className="gd-message" data-tone="ok" role="status">{result}</p> : null}
        <p className="db-note">I voti diventano ufficiali, e la giornata si calcola, solo dalle 08:00 dopo il turno e con voti completi.</p>
      </section>

      <JobLog rows={logs} />

      <section className="sa-card db-panel" aria-label="Quando si legge">
        <details className="adm-fold">
          <summary>Quando si legge</summary>
          <div>
            <dl className="db-facts">
              <div><dt>Fine primo tempo</dt><dd>50 minuti dopo il via</dd></div>
              <div><dt>Fine partita</dt><dd>120 minuti dopo il via</dd></div>
              <div><dt>Voti ufficiali</dt><dd>08:00 del giorno dopo</dd></div>
              <div><dt>Calendario</dt><dd>ogni giorno alle 08:00</dd></div>
            </dl>
            <p className="db-note">Orari di Roma. Partite in contemporanea condividono la lettura; ogni lettura ha un solo nuovo tentativo, poi arriva un avviso su Telegram.</p>
          </div>
        </details>
      </section>

      <section className="sa-card db-panel" aria-label="Fonte dei voti">
        <details className="adm-fold">
          <summary>Fonte dei voti</summary>
          <div>
            <label className="adm-field">
              <span>Fonte</span>
              <select value={source.votesProvider} onChange={(event) => setSource({ ...source, votesProvider: event.target.value })}>
                <option value="fantacalcio">Fantacalcio</option>
                <option value="custom">Altro indirizzo</option>
              </select>
            </label>
            <label className="adm-field"><span>Indirizzo di base (si aggiungono stagione e giornata)</span><input value={source.votesSourceUrl} inputMode="url" onChange={(event) => setSource({ ...source, votesSourceUrl: event.target.value })} /></label>
            {sourceDirty ? (
              <button
                className="sa-btn sa-btn-gold"
                type="button"
                disabled={!settings.ready || pending}
                onClick={() => {
                  if (window.confirm("Cambiare la fonte dei voti? Da adesso le letture usano questo indirizzo.")) void save({ ...settings, ...source }, "Fonte salvata.");
                }}
              >
                Salva la fonte
              </button>
            ) : null}
            <p className="db-note">La fonte degli indisponibili si cambia in «Calciatori».</p>
          </div>
        </details>
      </section>

      <section className="sa-card db-panel" aria-label="Prove Telegram">
        <details className="adm-fold">
          <summary>Prove Telegram</summary>
          <div>
            <button className="sa-btn sa-btn-dark" type="button" disabled={pending} onClick={() => telegram("alert")}>Invia un messaggio di prova</button>
            <button className="sa-btn sa-btn-dark" type="button" disabled={pending} onClick={() => telegram("error")}>Prova un avviso di errore</button>
            <p className="db-note">Non toccano il database. L&apos;avviso di errore parte al massimo una volta all&apos;ora.</p>
          </div>
        </details>
      </section>
    </div>
  );
}
