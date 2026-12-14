"use client";

import { useState } from "react";
import { AdminSheet, Switch } from "@/components/admin/AdminSheet";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";
import {
  ALERT_BODY_MAX,
  ALERT_MAX_LEAD,
  ALERT_MIN_LEAD,
  ALERT_TITLE_MAX,
  ALERT_WORDS,
  LAST_CALL_MINUTES,
  type SurvivorAlertSettings,
} from "@/lib/survivor/alerts";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";

export type SurvivorAlertsSetup = Record<Competition, SurvivorAlertSettings>;

const STEP = 30;
const GAMES: Competition[] = ["serie-a", "premier"];
const hoursText = (minutes: number) => (minutes / 60).toLocaleString("it-IT", { maximumFractionDigits: 2 });

async function saveAlerts(game: Competition, next: SurvivorAlertSettings) {
  const response = await fetch("/api/admin/survivor-alerts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game, ...next }),
  });
  const body = (await response.json().catch(() => ({}))) as SurvivorAlertSettings & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Salvataggio non riuscito.");
  return body;
}

function TextsEditor({ game, item, pending, onSave, onClose }: {
  game: Competition;
  item: SurvivorAlertSettings;
  pending: boolean;
  onSave: (next: SurvivorAlertSettings) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(item);
  const dirty = (["title", "body", "lastTitle", "lastBody"] as const).some((key) => draft[key] !== item[key]);
  const valid = (["title", "body", "lastTitle", "lastBody"] as const).every((key) => draft[key].trim().length >= 2);
  const field = (key: "title" | "body" | "lastTitle" | "lastBody", label: string, long: boolean) => (
    <label className="adm-field">
      <span>{label}</span>
      {long
        ? <textarea rows={3} value={draft[key]} maxLength={ALERT_BODY_MAX} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
        : <input value={draft[key]} maxLength={ALERT_TITLE_MAX} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />}
    </label>
  );
  return (
    <AdminSheet title={`Testi · ${COMPETITIONS[game].name}`} subtitle="Le parole tra graffe si riempiono da sole." dirty={dirty} onClose={onClose}>
      {field("title", "Primo avviso: titolo", false)}
      {field("body", "Primo avviso: testo", true)}
      {field("lastTitle", "Ultima chiamata: titolo", false)}
      {field("lastBody", "Ultima chiamata: testo", true)}
      <ul className="adm-words">
        {ALERT_WORDS.map(([word, meaning]) => (
          <li key={word}><b>{word}</b> <span>{meaning}</span></li>
        ))}
      </ul>
      <button className="sa-btn sa-btn-gold" type="button" disabled={!dirty || !valid || pending} onClick={() => onSave(draft)}>Salva i testi</button>
    </AdminSheet>
  );
}

function GameAlerts({ game, initial }: { game: Competition; initial: SurvivorAlertSettings }) {
  const [saved, setSaved] = useState(initial);
  const [lead, setLead] = useState(initial.leadMinutes);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const changed = lead !== saved.leadMinutes;

  async function save(next: SurvivorAlertSettings, done: string) {
    const before = saved;
    setBusy(true);
    // Gli interruttori si muovono subito; se il salvataggio non riesce tornano indietro.
    setSaved(next);
    try {
      const result = await saveAlerts(game, next);
      setSaved(result);
      setLead(result.leadMinutes);
      setEditing(false);
      pushToast("ok", done);
    } catch (reason) {
      setSaved(before);
      setLead(before.leadMinutes);
      pushToast("err", readableError(reason, "Salvataggio non riuscito."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sa-card db-panel" aria-label={`Avvisi ${COMPETITIONS[game].name}`}>
      <div className="adm-row">
        <span className="gd-teams">
          <strong>{COMPETITIONS[game].name}</strong>
          <small>«Scegli la squadra», a chi non ha ancora scelto</small>
        </span>
        <Switch label={`Avvisi ${COMPETITIONS[game].name}`} checked={saved.enabled} disabled={busy} onChange={(enabled) => void save({ ...saved, enabled }, enabled ? "Avvisi accesi." : "Avvisi spenti.")} />
      </div>
      {saved.enabled ? (
        <>
          <div className="adm-hours">
            <button type="button" aria-label="Mezz'ora in meno" disabled={busy || lead <= ALERT_MIN_LEAD} onClick={() => setLead(Math.max(ALERT_MIN_LEAD, lead - STEP))}>−</button>
            <span><b>{hoursText(lead)}</b> ore prima della chiusura</span>
            <button type="button" aria-label="Mezz'ora in più" disabled={busy || lead >= ALERT_MAX_LEAD} onClick={() => setLead(Math.min(ALERT_MAX_LEAD, lead + STEP))}>+</button>
          </div>
          {changed ? <button className="sa-btn sa-btn-gold" type="button" disabled={busy} onClick={() => void save({ ...saved, leadMinutes: lead }, "Orario salvato.")}>Salva l&apos;orario</button> : null}
          <div className="adm-row">
            <span className="gd-teams">
              <strong>Ultima chiamata</strong>
              <small>{LAST_CALL_MINUTES} minuti prima della chiusura, solo a chi ancora non ha scelto</small>
            </span>
            <Switch label={`Ultima chiamata ${COMPETITIONS[game].name}`} checked={saved.lastCall} disabled={busy} onChange={(lastCall) => void save({ ...saved, lastCall }, lastCall ? "Ultima chiamata accesa." : "Ultima chiamata spenta.")} />
          </div>
          <button type="button" className="sa-btn sa-btn-line" onClick={() => setEditing(true)}>Modifica i testi</button>
        </>
      ) : null}
      <p className="db-note">Arriva solo a chi ha le notifiche accese, una volta per turno. L&apos;orario è approssimato: la verifica gira ogni 15 minuti.</p>
      {editing ? <TextsEditor game={game} item={saved} pending={busy} onSave={(next) => void save(next, "Testi salvati.")} onClose={() => setEditing(false)} /> : null}
    </section>
  );
}

/** `only`: gli avvisi di un gioco solo, nelle sue impostazioni. */
export function SurvivorAlertsPanel({ setup, only }: { setup: SurvivorAlertsSetup | null; only?: Competition }) {
  if (!setup) return <p className="gd-message" data-tone="bad">Avvisi di Survivor non disponibili. Ricarica tra poco.</p>;
  return <>{(only ? [only] : GAMES).map((game) => <GameAlerts key={game} game={game} initial={setup[game]} />)}</>;
}
