"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { TeamLook } from "@/lib/server/team-look";
import { readableError } from "@/lib/feedback";
import { hasOwnTeamName, TEAM_NAME_MAX } from "@/lib/team-name";

export function TeamSettings({ look }: { look: TeamLook }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(look.name);
  const [primary, setPrimary] = useState(look.primary);
  const [secondary, setSecondary] = useState(look.secondary);
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setNote(null);
    setError(null);
    try {
      const form = new FormData();
      form.set("name", name);
      form.set("primary", primary);
      form.set("secondary", secondary);
      if (file) form.set("file", file);
      const response = await fetch("/api/team-look", { method: "POST", body: form });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Salvataggio non riuscito.");
      setNote("Nome, colori e logo salvati.");
      setFile(null);
      router.refresh();
    } catch (reason) {
      setError(readableError(reason, "Salvataggio non riuscito."));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button className="hero-settings" type="button" aria-label="Impostazioni squadra" title="Impostazioni squadra" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.8l1.2 2.5 2.7-.5 1 2.5 2.5 1-.5 2.7 2.3 1.5-2.3 1.5.5 2.7-2.5 1-1 2.5-2.7-.5-1.2 2.5-1.2-2.5-2.7.5-1-2.5-2.5-1 .5-2.7L2.8 12.5l2.3-1.5-.5-2.7 2.5-1 1-2.5 2.7.5z" />
        </svg>
      </button>
      {hasOwnTeamName(look.name) ? null : (
        <button className="hero-nudge" type="button" onClick={() => setOpen(true)}>Dai un nome alla tua squadra</button>
      )}
      {open ? (
        <div className="team-sheet" role="dialog" aria-label="Impostazioni squadra">
          <div className="team-sheet-card">
            <div className="team-sheet-head">
              <h2>Impostazioni squadra</h2>
              <button className="ghost" type="button" onClick={() => setOpen(false)}>Chiudi</button>
            </div>
            <label>Nome squadra<input value={name} maxLength={TEAM_NAME_MAX} onFocus={(event) => { if (!hasOwnTeamName(event.target.value)) event.target.select(); }} onChange={(event) => setName(event.target.value)} /></label>
            <div className="team-colors">
              <label>Colore principale<input type="color" value={primary} onChange={(event) => setPrimary(event.target.value)} /></label>
              <label>Colore secondario<input type="color" value={secondary} onChange={(event) => setSecondary(event.target.value)} /></label>
            </div>
            <label>Logo<input type="file" accept="image/png,image/jpeg" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
            <p className="small muted">PNG o JPEG entro 2 MB. Nome e immagine vengono rifiutati se contengono volgarità o un contenuto esplicito.</p>
            {note ? <p className="small">{note}</p> : null}
            {error ? <p className="banner">{error}</p> : null}
            <button className="primary" type="button" disabled={pending} onClick={() => void save()}>{pending ? "Salvataggio..." : "Salva"}</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
