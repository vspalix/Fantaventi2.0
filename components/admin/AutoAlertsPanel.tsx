"use client";

import { useState } from "react";
import { AdminSheet, Switch } from "@/components/admin/AdminSheet";
import { readableError } from "@/lib/feedback";
import { SurvivorAlertsPanel, type SurvivorAlertsSetup } from "@/components/admin/SurvivorAlertsPanel";
import { NOTIFICATION_INFO, type NotificationKind, type NotificationTemplate } from "@/lib/notification-templates";
import { pushToast } from "@/lib/toast";

export type ReminderPreview = {
  settings: { enabled: boolean; leadMinutes: number; ready: boolean };
  next: {
    gameweek: number;
    deadlineAt: string;
    momentAt: string;
    overdue: boolean;
    pending: number | null;
    reminded: number;
    blocked: string | null;
  } | null;
};

export type AlertsSetup = { ready: boolean; templates: NotificationTemplate[] };

const SHORT: Record<NotificationKind, string> = {
  deadline: "Ultimo avviso prima della chiusura",
  bonus: "Gol, assist o rigore parato di un titolare",
};

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
const STEP = 30;
const MIN_LEAD = 60;
const MAX_LEAD = 48 * 60;

const hoursText = (minutes: number) => (minutes / 60).toLocaleString("it-IT", { maximumFractionDigits: 2 });
const teams = (count: number) => (count === 1 ? "1 squadra" : `${count} squadre`);

function reminderStatus(preview: ReminderPreview) {
  const next = preview.next;
  if (!next) return "Nessuna giornata da schierare nei prossimi 30 giorni.";
  const head = `Giornata ${next.gameweek}: chiude ${WHEN.format(new Date(next.deadlineAt))}.`;
  if (next.reminded > 0) return `${head} Già avvisate ${teams(next.reminded)}.`;
  if (!preview.settings.enabled) return head;
  if (next.blocked) return `${head} Per ora niente promemoria. ${next.blocked}`;
  const missing = next.pending === null ? "" : ` Senza formazione: ${teams(next.pending)}.`;
  return next.overdue ? `${head} Parte a breve.${missing}` : `${head} Parte ${WHEN.format(new Date(next.momentAt))}.${missing}`;
}

async function postJson<T>(url: string, body: unknown) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Salvataggio non riuscito.");
  return result;
}

function Reminder({ initial }: { initial: ReminderPreview }) {
  const [preview, setPreview] = useState(initial);
  const [lead, setLead] = useState(initial.settings.leadMinutes);
  const [busy, setBusy] = useState(false);
  const ready = preview.settings.ready;
  const changed = lead !== preview.settings.leadMinutes;

  async function save(enabled: boolean, leadMinutes: number) {
    const before = preview;
    setBusy(true);
    // L'interruttore si muove subito; se il salvataggio non riesce torna indietro.
    setPreview({ ...preview, settings: { ...preview.settings, enabled } });
    try {
      const body = await postJson<ReminderPreview>("/api/admin/lineup-reminder", { enabled, leadMinutes });
      if (!body.settings) throw new Error("Salvataggio non riuscito.");
      setPreview(body);
      setLead(body.settings.leadMinutes);
      pushToast("ok", body.settings.enabled ? "Promemoria salvato." : "Promemoria spento.");
    } catch (reason) {
      setPreview(before);
      pushToast("err", readableError(reason, "Salvataggio non riuscito."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sa-card db-panel" aria-label="Promemoria formazioni">
      <div className="adm-row">
        <span className="gd-teams">
          <strong>Promemoria formazioni</strong>
          <small>A chi non ha ancora schierato</small>
        </span>
        <Switch label="Promemoria formazioni" checked={preview.settings.enabled} disabled={!ready || busy} onChange={(enabled) => void save(enabled, preview.settings.leadMinutes)} />
      </div>
      {preview.settings.enabled ? (
        <>
          <div className="adm-hours">
            <button type="button" aria-label="Mezz'ora in meno" disabled={busy || lead <= MIN_LEAD} onClick={() => setLead(Math.max(MIN_LEAD, lead - STEP))}>−</button>
            <span><b>{hoursText(lead)}</b> ore prima della chiusura</span>
            <button type="button" aria-label="Mezz'ora in più" disabled={busy || lead >= MAX_LEAD} onClick={() => setLead(Math.min(MAX_LEAD, lead + STEP))}>+</button>
          </div>
          {changed ? <button className="sa-btn sa-btn-gold" type="button" disabled={busy} onClick={() => void save(true, lead)}>Salva l&apos;orario</button> : null}
        </>
      ) : null}
      <p className="db-note">{ready ? reminderStatus(preview) : "Il promemoria non si può usare: manca una modifica al database."}</p>
    </section>
  );
}

function AlertEditor({ item, pending, onSave, onClose }: { item: NotificationTemplate; pending: boolean; onSave: (next: NotificationTemplate) => void; onClose: () => void }) {
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const info = NOTIFICATION_INFO[item.kind];
  const dirty = title !== item.title || body !== item.body;
  const valid = title.trim().length >= 2 && body.trim().length >= 2;
  return (
    <AdminSheet title={info.label} subtitle={info.when} dirty={dirty} onClose={onClose}>
      <label className="adm-field"><span>Titolo</span><input value={title} maxLength={60} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="adm-field"><span>Testo</span><textarea rows={3} value={body} maxLength={200} onChange={(event) => setBody(event.target.value)} /></label>
      <ul className="adm-words">
        {info.words.map(([word, meaning]) => (
          <li key={word}>
            <button type="button" onClick={() => setBody((current) => `${current}${current.endsWith(" ") || !current ? "" : " "}${word}`)}>{word}</button>
            <span>{meaning}</span>
          </li>
        ))}
      </ul>
      <button className="sa-btn sa-btn-gold" type="button" disabled={!dirty || !valid || pending} onClick={() => onSave({ ...item, title, body })}>Salva il testo</button>
    </AdminSheet>
  );
}

export function AutoAlertsPanel({ reminder, alerts, survivor }: { reminder: ReminderPreview | null; alerts: AlertsSetup | null; survivor?: SurvivorAlertsSetup | null }) {
  const [templates, setTemplates] = useState(alerts?.templates ?? []);
  const [editing, setEditing] = useState<NotificationKind | null>(null);
  const [pending, setPending] = useState(false);
  const current = templates.find((item) => item.kind === editing) ?? null;

  async function save(next: NotificationTemplate, done: string) {
    const before = templates;
    const list = templates.map((item) => (item.kind === next.kind ? next : item));
    setPending(true);
    setTemplates(list);
    try {
      await postJson("/api/admin/push", { templates: list });
      pushToast("ok", done);
      setEditing(null);
    } catch (reason) {
      setTemplates(before);
      pushToast("err", readableError(reason, "Salvataggio non riuscito."));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {reminder ? <Reminder initial={reminder} /> : <p className="gd-message" data-tone="bad">Promemoria non disponibile. Ricarica tra poco.</p>}
      {survivor === undefined ? null : <SurvivorAlertsPanel setup={survivor} />}
      <section className="sa-card db-panel" aria-label="Avvisi durante le partite">
        <header><h2 className="sa-cap">Durante le partite</h2></header>
        {!alerts ? <p className="gd-message" data-tone="bad">Avvisi non disponibili. Ricarica tra poco.</p> : (
          <ul className="gd-list">
            {templates.map((item) => (
              <li className="adm-row" key={item.kind}>
                <button type="button" className="adm-open" disabled={!alerts.ready} aria-haspopup="dialog" onClick={() => setEditing(item.kind)}>
                  <span className="gd-teams">
                    <strong>{NOTIFICATION_INFO[item.kind].label}</strong>
                    <small>{SHORT[item.kind]}</small>
                  </span>
                  <span className="adm-edit">Testo</span>
                </button>
                <Switch
                  label={NOTIFICATION_INFO[item.kind].label}
                  checked={item.enabled}
                  disabled={!alerts.ready || pending}
                  onChange={(enabled) => void save({ ...item, enabled }, enabled ? "Avviso acceso." : "Avviso spento.")}
                />
              </li>
            ))}
          </ul>
        )}
        {alerts && !alerts.ready ? <p className="db-note">Questi avvisi non si possono modificare: manca la tabella nel database.</p> : null}
      </section>
      {current ? <AlertEditor item={current} pending={pending} onSave={(next) => void save(next, "Testo salvato.")} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
