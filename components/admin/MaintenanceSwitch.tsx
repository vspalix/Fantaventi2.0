"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { readableError } from "@/lib/feedback";

type State = { enabled: boolean; message: string };

/** Sola lettura per tutti: l'interruttore chiede conferma, perché blocca formazioni e rose. */
export function MaintenanceSwitch() {
  const [saved, setSaved] = useState<State | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useSave();

  useEffect(() => {
    void request<State>("/api/admin/maintenance")
      .then((body) => {
        setSaved({ enabled: Boolean(body.enabled), message: body.message ?? "" });
        setMessage(body.message ?? "");
      })
      .catch((reason) => setError(readableError(reason, "Interruttore non disponibile.")));
  }, []);

  async function save(enabled: boolean) {
    await run(async () => {
      const body = await request<State>("/api/admin/maintenance", json({ enabled, message }));
      setSaved({ enabled: Boolean(body.enabled), message: body.message ?? message });
      setMessage(body.message ?? message);
      return body.enabled ? "Sito in sola lettura." : "Formazioni e rose di nuovo aperte.";
    });
  }

  return (
    <section className="sa-card db-panel" aria-label="Manutenzione">
      {error ? <p className="gd-message" data-tone="bad" role="alert">{error}</p> : null}
      <div className="adm-row">
        <span className="gd-teams">
          <strong className={saved?.enabled ? "sa-warn" : undefined}>{saved?.enabled ? "Manutenzione accesa" : "Manutenzione"}</strong>
          <small>{saved?.enabled ? "Nessuno può inviare formazioni o cambiare rosa" : "Mette il sito in sola lettura"}</small>
        </span>
        <Switch
          label="Manutenzione"
          checked={saved?.enabled ?? false}
          disabled={!saved || pending}
          onChange={(enabled) => {
            const question = enabled
              ? "Mettere il sito in sola lettura? Nessuno potrà inviare formazioni o cambiare rosa finché non la spegni."
              : "Riaprire formazioni e rose?";
            if (window.confirm(question)) void save(enabled);
          }}
        />
      </div>
      <label className="adm-field"><span>Messaggio mostrato a chi usa l&apos;app</span><textarea rows={2} value={message} disabled={!saved} onChange={(event) => setMessage(event.target.value)} /></label>
      {saved && message !== saved.message ? (
        <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={() => void save(saved.enabled)}>Salva il messaggio</button>
      ) : null}
    </section>
  );
}
